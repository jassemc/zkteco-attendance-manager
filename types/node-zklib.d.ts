// node-zklib ships no types. Only the surface this app actually uses is declared.
declare module 'node-zklib' {
  class ZKLib {
    constructor(ip: string, port: number, timeout: number, inport: number)
    zklibUdp: {
      readWithBuffer(request: Buffer | string): Promise<{ data: Buffer; err: unknown }>
      freeData(): Promise<unknown>
    }
    createSocket(cbErr?: unknown, cbClose?: unknown): Promise<unknown>
    disconnect(): Promise<unknown>
    getInfo(): Promise<{ userCounts: number; logCounts: number; logCapacity: number }>
    getUsers(): Promise<{ data: { uid: number; role: number; name: string; userId: number }[] }>
    getAttendances(cb?: unknown): Promise<{ data: { deviceUserId: number; recordTime: string; ip: string }[] }>
    executeCmd(command: number, data: Buffer | string): Promise<Buffer>
    disableDevice(): Promise<unknown>
    enableDevice(): Promise<unknown>
  }
  export = ZKLib
}

declare module 'node-zklib/constants' {
  export const COMMANDS: Record<string, number>
  export const REQUEST_DATA: Record<string, Buffer>
}
