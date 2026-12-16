export declare const iosDevice: (options: {
  name: "iphone" | "ipad"
  app: string
  exec: (command: string, args: string[]) => string
  sleep: (milliseconds: number) => Promise<void>
}) => { reset: () => Promise<void> }
