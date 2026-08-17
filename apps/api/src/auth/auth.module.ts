import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';

import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PapeisGuard } from './guards/papeis.guard';
import { SenhaService } from './senha.service';
import { TokenService } from './token.service';
import { TrocaDeSenhaGuard } from './guards/troca-de-senha.guard';

/** Login, refresh, guards e decorators @Papeis / @UsuarioAtual. */
@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const secret = config.get<string>('JWT_SECRET');

        if (secret === undefined || secret.length === 0) {
          throw new Error('JWT_SECRET não configurado. Veja o .env.example.');
        }

        // Em segundos, não como string "15m": assim o tipo fecha sem cast e
        // fica consistente com as outras durações do .env.
        const minutos = Number(
          config.get<string>('JWT_EXPIRACAO_MINUTOS', '15'),
        );

        return { secret, signOptions: { expiresIn: minutos * 60 } };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    SenhaService,
    TokenService,
    JwtAuthGuard,
    TrocaDeSenhaGuard,
    PapeisGuard,
  ],
  // Os guards são exportados para o AppModule registrá-los como APP_GUARD na
  // ordem da cascata descrita na seção 4.
  exports: [
    AuthService,
    SenhaService,
    TokenService,
    JwtAuthGuard,
    TrocaDeSenhaGuard,
    PapeisGuard,
  ],
})
export class AuthModule {}
