import { afterEach, describe, expect, it, vi } from 'vitest';
import { type CallOptions, Metadata } from 'nice-grpc-common';
import { ClientError, Status } from 'nice-grpc-web';
import { jobFeedClient } from '@/lib/client';
import { JobId } from '@/lib/grpc/jobworkerp/data/job';
import type { EnqueueWithFeedRequest, SendFeedRequest } from '@/lib/grpc/jobworkerp/service/job_feed';
import { type SendOutcome, grpcFeedApi } from './feed-api';

const signal = new AbortController().signal;

describe('grpcFeedApi', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function answerWith(error: unknown, trailer = new Metadata()) {
    vi.spyOn(jobFeedClient, 'sendFeed').mockImplementation(async (_, options?: CallOptions) => {
      options?.onTrailer?.(trailer);
      throw error;
    });
    return grpcFeedApi.send({} as SendFeedRequest, signal);
  }

  it.each<[Status, SendOutcome['kind']]>([
    [Status.ABORTED, 'unknown-writer'],
    [Status.FAILED_PRECONDITION, 'closed'],
    [Status.NOT_FOUND, 'closed'],
    [Status.RESOURCE_EXHAUSTED, 'busy'],
    [Status.UNAVAILABLE, 'unanswered'],
    [Status.UNKNOWN, 'unanswered'],
    [Status.UNAUTHENTICATED, 'rejected'],
    [Status.INVALID_ARGUMENT, 'rejected'],
  ])('tells what status %s means for the input', async (status, kind) => {
    expect((await answerWith(new ClientError('/test', status, ''))).kind).toBe(kind);
  });

  it('takes a request that timed out as unanswered', async () => {
    const outcome = await answerWith(new DOMException('aborted', 'AbortError'));
    expect(outcome).toEqual({ kind: 'unanswered' });
  });

  it('reads the last accepted number when input is missing', async () => {
    const missing = new ClientError('/test', Status.OUT_OF_RANGE, 'input is missing');
    const trailer = new Metadata({ 'x-feed-last-seq': '12' });
    expect(await answerWith(missing, trailer)).toEqual({ kind: 'gap', lastSeq: 12 });
    expect((await answerWith(missing)).kind).toBe('rejected');
  });

  it.each(['onHeader', 'onTrailer'] as const)('reads the job ID from %s', (position) => {
    vi.spyOn(jobFeedClient, 'enqueueWithFeed').mockImplementation((_, options?: CallOptions) => {
      const jobId = JobId.encode({ value: '42' }).finish();
      options?.[position]?.(new Metadata({ 'x-job-id-bin': jobId }));
      return (async function* () {})();
    });
    const onJobId = vi.fn();
    grpcFeedApi.enqueue({} as EnqueueWithFeedRequest, signal, onJobId);
    expect(onJobId).toHaveBeenCalledExactlyOnceWith('42');
  });
});
