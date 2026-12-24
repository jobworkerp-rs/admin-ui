import type { Metadata } from 'nice-grpc-common';
import { ClientError, Status } from 'nice-grpc-web';
import { jobClient, jobFeedClient, jobResultClient } from '@/lib/client';
import { isPermanentError } from '@/lib/grpc-utils';
import type { ResultOutputItem } from '@/lib/grpc/jobworkerp/data/common';
import { JobId } from '@/lib/grpc/jobworkerp/data/job';
import type { EnqueueWithFeedRequest, SendFeedRequest } from '@/lib/grpc/jobworkerp/service/job_feed';

const JOB_ID_HEADER = 'x-job-id-bin';
const LAST_SEQ_HEADER = 'x-feed-last-seq';

/** What the server answered to one piece of input. */
export type SendOutcome =
  | { kind: 'accepted' }
  | { kind: 'gap'; lastSeq: number }
  | { kind: 'unknown-writer' }
  | { kind: 'closed' }
  /** Not accepted; the same request can be sent again later. */
  | { kind: 'busy' }
  /** No answer: it may or may not have been accepted. */
  | { kind: 'unanswered' }
  | { kind: 'rejected'; message: string };

/** The RPCs a console uses, so that tests can stand in for the server. */
export interface FeedApi {
  enqueue(
    request: EnqueueWithFeedRequest,
    signal: AbortSignal,
    onJobId: (jobId: string) => void,
  ): AsyncIterable<ResultOutputItem>;
  listen(
    jobId: string,
    afterSeq: number,
    signal: AbortSignal,
    onOpen: () => void,
  ): AsyncIterable<ResultOutputItem>;
  send(request: SendFeedRequest, signal: AbortSignal): Promise<SendOutcome>;
  terminate(jobId: string): Promise<void>;
}

function readJobId(metadata: Metadata): string | undefined {
  const bytes = metadata.get(JOB_ID_HEADER);
  return bytes && JobId.decode(bytes).value;
}

function sendFailure(error: unknown, metadata: Metadata | undefined): SendOutcome {
  if (!(error instanceof ClientError)) return { kind: 'unanswered' };
  switch (error.code) {
    case Status.OUT_OF_RANGE: {
      const lastSeq = Number(metadata?.get(LAST_SEQ_HEADER) ?? NaN);
      return Number.isSafeInteger(lastSeq)
        ? { kind: 'gap', lastSeq }
        : { kind: 'rejected', message: error.details };
    }
    case Status.ABORTED:
      return { kind: 'unknown-writer' };
    case Status.FAILED_PRECONDITION:
    case Status.NOT_FOUND:
      return { kind: 'closed' };
    case Status.RESOURCE_EXHAUSTED:
      return { kind: 'busy' };
    default:
      return isPermanentError(error)
        ? { kind: 'rejected', message: error.details }
        : { kind: 'unanswered' };
  }
}

export const grpcFeedApi: FeedApi = {
  enqueue(request, signal, onJobId) {
    // An error can carry the job ID too: the job may have been enqueued then.
    const onMetadata = (metadata: Metadata) => {
      const jobId = readJobId(metadata);
      if (jobId) onJobId(jobId);
    };
    return jobFeedClient.enqueueWithFeed(request, {
      signal,
      onHeader: onMetadata,
      onTrailer: onMetadata,
    });
  },
  listen(jobId, afterSeq, signal, onOpen) {
    return jobResultClient.listenStream(
      { jobId: { value: jobId }, afterSeq: String(afterSeq) },
      { signal, onHeader: onOpen },
    );
  },
  async send(request, signal) {
    let metadata: Metadata | undefined;
    try {
      await jobFeedClient.sendFeed(request, {
        signal,
        onTrailer: (trailer) => {
          metadata = trailer;
        },
      });
      return { kind: 'accepted' };
    } catch (error) {
      return sendFailure(error, metadata);
    }
  },
  async terminate(jobId) {
    await jobClient.delete({ value: jobId });
  },
};
