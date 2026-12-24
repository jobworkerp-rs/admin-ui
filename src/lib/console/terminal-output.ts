import * as protobuf from 'protobufjs';

// The part that the results of COMMAND, DOCKER and SANDBOX sessions have in
// common, so that a session can be continued without looking up its runner.
const SESSION_OUTPUT_PROTO = `
syntax = "proto3";
message SessionOutput {
  message Output { bytes data = 2; }
  message Exit { optional int32 exit_code = 1; }
  oneof result {
    Output output = 1;
    Exit exit = 2;
  }
}`;

const SessionOutput = protobuf.parse(SESSION_OUTPUT_PROTO).root.lookupType('SessionOutput');

export type SessionOutput =
  | { kind: 'output'; bytes: Uint8Array }
  | { kind: 'exit'; exitCode?: number };

export function decodeSessionOutput(data: Uint8Array): SessionOutput | undefined {
  const { output, exit } = SessionOutput.toObject(SessionOutput.decode(data)) as {
    output?: { data?: Uint8Array };
    exit?: { exitCode?: number };
  };
  if (output) return { kind: 'output', bytes: output.data ?? new Uint8Array() };
  return exit && { kind: 'exit', exitCode: exit.exitCode };
}
