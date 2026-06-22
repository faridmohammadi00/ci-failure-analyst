import { utilities as nestWinstonUtilities, WinstonModule } from 'nest-winston';
import * as winston from 'winston';

export const createWinstonLogger = () =>
  WinstonModule.createLogger({
    transports: [
      new winston.transports.Console({
        format: winston.format.combine(
          winston.format.timestamp(),
          winston.format.errors({ stack: true }),
          winston.format.json(),
          nestWinstonUtilities.format.nestLike('ci-failure-analyst', {
            prettyPrint: process.env.NODE_ENV !== 'production',
          }),
        ),
      }),
    ],
  });
