import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { env } from '../../env';

@Module({
  imports: env.POSTGRES_HOST
    ? [
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: env.POSTGRES_HOST,
          port: env.POSTGRES_PORT,
          database: env.POSTGRES_DB,
          username: env.POSTGRES_USER,
          password: env.POSTGRES_PASSWORD,
          ssl:
            env.NODE_ENV === 'development'
              ? false
              : { rejectUnauthorized: false },
          synchronize: true,
          autoLoadEntities: true,
          logging: env.NODE_ENV === 'development',
        }),
      ]
    : [],
})
export class DatabaseModule {}
