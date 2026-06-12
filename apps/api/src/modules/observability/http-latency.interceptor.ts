import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { finalize, Observable, tap } from 'rxjs';
import { MetricsService } from './metrics.service';

@Injectable()
export class HttpLatencyInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const startedAt = Date.now();
    let recorded = false;

    const record = (statusCode: number) => {
      const durationMs = Date.now() - startedAt;
      const method = request.method;
      const route = this.routeLabel(request);

      this.metrics.recordRequestLatency(durationMs);
      this.metrics.recordHttpRequest(method, route, statusCode);
      this.metrics.recordHttpRequestDuration(
        method,
        route,
        statusCode,
        durationMs / 1000,
      );
      recorded = true;
    };

    return next.handle().pipe(
      tap({
        error: (error: unknown) => {
          record(this.errorStatus(error));
        },
      }),
      finalize(() => {
        if (!recorded) {
          record(http.getResponse<Response>().statusCode);
        }
      }),
    );
  }

  private routeLabel(request: Request) {
    if (request.route?.path) {
      return `${request.baseUrl ?? ''}${request.route.path}`;
    }

    return 'unmatched';
  }

  private errorStatus(error: unknown) {
    if (error instanceof HttpException) {
      return error.getStatus();
    }

    const status = (error as { status?: unknown; statusCode?: unknown } | null)
      ?.status;
    const statusCode = (
      error as { status?: unknown; statusCode?: unknown } | null
    )?.statusCode;
    const candidate = typeof status === 'number' ? status : statusCode;

    return typeof candidate === 'number' ? candidate : 500;
  }
}
