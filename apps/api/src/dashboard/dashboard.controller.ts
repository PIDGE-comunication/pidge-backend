import { Controller, Get } from '@nestjs/common';

import { DashboardService } from './dashboard.service';
import { Dashboard } from './tipos';
import { UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';
import {
  DashboardDaGestao,
  DashboardDoAluno,
  DashboardDoSuperAdmin,
} from './tipos';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';

/** Uma rota, resposta polimórfica por papel (§5.11). */
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @ApiExtraModels(DashboardDoAluno, DashboardDaGestao, DashboardDoSuperAdmin)
  @ApiOkResponse({
    schema: {
      oneOf: [
        { $ref: getSchemaPath(DashboardDoAluno) },
        { $ref: getSchemaPath(DashboardDaGestao) },
        { $ref: getSchemaPath(DashboardDoSuperAdmin) },
      ],
    },
  })
  @Get()
  async montar(@UsuarioAtual() usuario: UsuarioAutenticado): Promise<Dashboard> {
    return this.dashboard.montar(usuario);
  }
}
