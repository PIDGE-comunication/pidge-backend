import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Papel } from '@prisma/client';

import { PreviaDeSegmentacaoDto } from './dto/segmento.dto';
import { AlcanceDaSegmentacao } from './tipos';
import { SegmentacaoService } from './segmentacao.service';
import { Papeis } from '../auth/decorators';

/**
 * `POST /segmentos/previa` (§5.3).
 *
 * Mora no módulo `comunicados` porque quem responde é o `segmentacao.service`,
 * que a §9 coloca ali. O caminho da rota segue a §5.3.
 */
@Controller('segmentos')
export class SegmentosController {
  constructor(private readonly segmentacao: SegmentacaoService) {}

  @Papeis(Papel.SUPER_ADMIN, Papel.ADMIN, Papel.GREMIO)
  @Post('previa')
  @HttpCode(HttpStatus.OK)
  async previa(
    @Body() dto: PreviaDeSegmentacaoDto,
  ): Promise<AlcanceDaSegmentacao> {
    return this.segmentacao.calcularAlcance(
      dto.segmentos.map((segmento) => ({
        cursoId: segmento.cursoId ?? null,
        serie: segmento.serie ?? null,
        turno: segmento.turno ?? null,
      })),
    );
  }
}
