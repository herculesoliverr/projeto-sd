import { Injectable, LoggerService } from '@nestjs/common';
import pino from 'pino';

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

  log(message: string, fields: RideLogFields = {}) {
    this.logger.info(fields, message);
  }

  warn(message: string, fields: RideLogFields = {}) {
    this.logger.warn(fields, message);
  }

  error(message: string, trace?: string, fields: RideLogFields = {}) {
    this.logger.error({ ...fields, trace }, message);
  }
}
