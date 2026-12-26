declare module "@opencode/plugin" {
  export namespace Plugin {
    export function define<
      T extends {
        readonly id: string;
        setup(
          ctx: any,
        ): Promise<(() => Promise<void> | void) | void> | (() => Promise<void> | void) | void;
      },
    >(definition: T): T;
  }
}
