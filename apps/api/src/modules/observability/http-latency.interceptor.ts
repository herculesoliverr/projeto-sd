import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { finalize, Observable } from 'rxjs';
import { MetricsService } from './metrics.service';

@Injectable()
export class HttpLatencyInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const startedAt = Date.now();

    return next.handle().pipe(
      finalize(() => {
        const response = http.getResponse<Response>();
        const durationMs = Date.now() - startedAt;
        const durationSeconds = durationMs / 1000;

        const method = request.method;
        const route = request.route?.path || request.url;
        const statusCode = response.statusCode;

        this.metrics.recordRequestLatency(durationMs);
        this.metrics.recordHttpRequest(method, route, statusCode);
        this.metrics.recordHttpRequestDuration(
          method,
          route,
          statusCode,
          durationSeconds,
        );
      }),
    );
  }
}
