/**
 * The domain layer imports no Node or DOM API (architecture §3.1), so its
 * tsconfig has neither lib. TextEncoder is a standard global in every runtime
 * the domain runs in (Node, Electron renderer, browsers, React Native); only
 * the part of its surface that we use is declared here.
 */
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
