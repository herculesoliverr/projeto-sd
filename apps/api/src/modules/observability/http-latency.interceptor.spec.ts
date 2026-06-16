import {
  BadRequestException,
  type CallHandler,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { lastValueFrom, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpLatencyInterceptor } from './http-latency.interceptor';
import { MetricsService } from './metrics.service';

describe('HttpLatencyInterceptor', () => {
  let recordHttpRequest: ReturnType<typeof vi.fn>;
  let interceptor: HttpLatencyInterceptor;

  beforeEach(() => {
    recordHttpRequest = vi.fn();
    interceptor = new HttpLatencyInterceptor({
      recordRequestLatency: vi.fn(),
      recordHttpRequest,
      recordHttpRequestDuration: vi.fn(),
    } as unknown as MetricsService);
  });

  function context(statusCode = 200) {
    const request = {
      method: 'GET',
      baseUrl: '/api/rides',
      route: { path: '/:id' },
      url: '/api/rides/ride-1?include=events',
    } as Request;
    const response = { statusCode } as Response;

    return {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext;
  }

  it('uses the route template instead of IDs or query strings', async () => {
    const next = { handle: () => of({ ok: true }) } as CallHandler;

    await lastValueFrom(interceptor.intercept(context(), next));

    expect(recordHttpRequest).toHaveBeenCalledWith(
      'GET',
      '/api/rides/:id',
      200,
    );
  });

  it('records the actual HttpException status before the exception filter runs', async () => {
    const next = {
      handle: () => throwError(() => new BadRequestException('invalid ride')),
    } as CallHandler;

    await expect(
      lastValueFrom(interceptor.intercept(context(), next)),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(recordHttpRequest).toHaveBeenCalledWith(
      'GET',
      '/api/rides/:id',
      400,
    );
  });
});
