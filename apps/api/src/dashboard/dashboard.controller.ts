import { Controller, Get } from '@nestjs/common';

import { DashboardService } from './dashboard.service';
import type { Dashboard } from './tipos';
import { UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';

/** Uma rota, resposta polimórfica por papel (§5.11). */
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  async montar(@UsuarioAtual() usuario: UsuarioAutenticado): Promise<Dashboard> {
    return this.dashboard.montar(usuario);
  }
}
