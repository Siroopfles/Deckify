declare module "msw/node" {
  export interface SetupServer {
    listen: (options?: {
      onUnhandledFrame?: "bypass" | "warn" | "error" | ((frame: unknown) => void);
      onUnhandledRequest?: "bypass" | "warn" | "error" | ((req: Request) => void);
    }) => void;
    close: () => void;
    resetHandlers: (...nextHandlers: unknown[]) => void;
    use: (...handlers: unknown[]) => void;
  }

  export function setupServer(...handlers: unknown[]): SetupServer;
}
