import { Injectable } from '@nestjs/common';

@Injectable()
export class LamportClockService {
  private clock = 0;

  getClock(): number {
    return this.clock;
  }

  tick(): number {
    this.clock += 1;
    return this.clock;
  }

  update(receivedTimestamp: number | string): number {
    const received =
      typeof receivedTimestamp === 'string'
        ? parseInt(receivedTimestamp, 10)
        : receivedTimestamp;

    if (isNaN(received)) {
      return this.tick();
    }

    this.clock = Math.max(this.clock, received) + 1;
    return this.clock;
  }
}
