/**
 * Ambient TypeScript augmentation for Node 20 `autoSelectFamily` HTTP ClientRequestArgs
 * option used in `lib/ingestion/secure-external-fetch.ts` (commit 580f5022), keeping
 * the external transport file byte-for-byte untouched while satisfying `@types/node`.
 */
import 'node:http';
import 'http';

declare module 'node:http' {
  interface ClientRequestArgs {
    autoSelectFamily?: boolean;
  }
}

declare module 'http' {
  interface ClientRequestArgs {
    autoSelectFamily?: boolean;
  }
}
