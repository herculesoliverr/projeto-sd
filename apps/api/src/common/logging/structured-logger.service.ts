import { Injectable, LoggerService } from '@nestjs/common';
import pino from 'pino';
import { correlationStore } from './correlation-id.middleware';

type RideLogFields = {
  evento?: string;
  corrida_id?: string;
  servico_origem?: string;
  estado_anterior?: string | null;
  estado_novo?: string | null;
  motivo?: string;
};

@Injectable()
export class StructuredLogger implements LoggerService {
  private readonly logger = pino({
    level: process.env.LOG_LEVEL ?? 'info',
    timestamp: pino.stdTimeFunctions.isoTime,
  });

  private withCorrelation(
    fields: RideLogFields,
  ): RideLogFields & { correlation_id?: string } {
    const id = correlationStore.getStore();
    return id ? { ...fields, correlation_id: id } : fields;
  }

  log(message: string, fields: RideLogFields = {}) {
    this.logger.info(this.withCorrelation(fields), message);
  }

  warn(message: string, fields: RideLogFields = {}) {
    this.logger.warn(this.withCorrelation(fields), message);
  }

  error(message: string, trace?: string, fields: RideLogFields = {}) {
    this.logger.error({ ...this.withCorrelation(fields), trace }, message);
  }
}
