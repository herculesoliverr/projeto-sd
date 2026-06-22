import { Injectable, NestMiddleware } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

export const correlationStore = new AsyncLocalStorage<string>();

export const CORRELATION_ID_HEADER = 'x-correlation-id';

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    const id =
      (req.headers[CORRELATION_ID_HEADER] as string | undefined) ??
      randomUUID();
    res.setHeader(CORRELATION_ID_HEADER, id);
    correlationStore.run(id, next);
  }
}
