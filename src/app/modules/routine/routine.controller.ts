import {
  RoutineEntity,
  RoutineRequestDto,
  RoutineSessionRequestDto,
} from '@app/entity-data-models';
import type {
  CreateRoutineFolderRequest,
  GlobalRoutineStats,
  PaginatedRoutineSessions,
  RenameRoutineFolderRequest,
  RoutineFolderResponse,
  RoutineLayoutRequest,
  RoutineResponse,
  RoutineSession,
  RoutineSessionBurnSummary,
} from '@sergiomesasyelamos2000/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  CurrentUser,
  CurrentUserData,
} from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RequireSubscription } from '../subscription/decorators/require-subscription.decorator';
import { SubscriptionGuard } from '../subscription/guards/subscription.guard';
import { SessionsQueryDto } from './dto/sessions-query.dto';
import { RoutineService } from './routine.service';
import {
  mapGlobalStatsToContract,
  mapPaginatedSessionsToContract,
  mapRoutineListToContract,
  mapRoutineToContract,
  mapSessionListToContract,
  mapSessionToContract,
} from './mappers/routine-contract.mapper';

@Controller('routines')
@UseGuards(JwtAuthGuard)
export class RoutineController {
  constructor(
    @InjectRepository(RoutineEntity)
    public routineRepository: Repository<RoutineEntity>,
    private readonly routineService: RoutineService,
  ) {}

  @Get('test-no-auth')
  async testNoAuth() {
    return {
      message: 'Backend is reachable!',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('sessions')
  async getAllSessions(
    @CurrentUser() user: CurrentUserData,
    @Query() query: SessionsQueryDto,
  ): Promise<
    | PaginatedRoutineSessions
    | RoutineSessionBurnSummary[]
  > {
    if (query.fields === 'burn') {
      const rows = await this.routineService.getAllSessionBurnSummaries(user.id);
      return rows.map(row => ({
        id: row.id,
        createdAt:
          row.createdAt instanceof Date
            ? row.createdAt.toISOString()
            : row.createdAt,
        caloriesBurned: row.caloriesBurned,
      }));
    }

    const page = await this.routineService.getAllSessionsPage(user.id, {
      limit: query.limit,
      cursor: query.cursor,
    });
    return mapPaginatedSessionsToContract(page);
  }

  @Get('stats/global')
  async getGlobalStats(
    @CurrentUser() user: CurrentUserData,
  ): Promise<GlobalRoutineStats> {
    const result = await this.routineService.getGlobalStats(user.id);
    return mapGlobalStatsToContract(result);
  }

  @Get('folders')
  async findFolders(
    @CurrentUser() user: CurrentUserData,
  ): Promise<RoutineFolderResponse[]> {
    return this.routineService.findFolders(user.id);
  }

  @Post('folders')
  async createFolder(
    @Body() body: CreateRoutineFolderRequest,
    @CurrentUser() user: CurrentUserData,
  ): Promise<RoutineFolderResponse> {
    return this.routineService.createFolder(user.id, body?.title ?? 'Grupo');
  }

  @Patch('folders/:id')
  async renameFolder(
    @Param('id') id: string,
    @Body() body: RenameRoutineFolderRequest,
    @CurrentUser() user: CurrentUserData,
  ): Promise<RoutineFolderResponse> {
    return this.routineService.renameFolder(
      user.id,
      id,
      body?.title ?? 'Grupo',
    );
  }

  @Delete('folders/:id')
  @HttpCode(204)
  async deleteFolder(
    @Param('id') id: string,
    @CurrentUser() user: CurrentUserData,
  ): Promise<void> {
    await this.routineService.deleteFolder(user.id, id);
  }

  @Put('layout')
  @HttpCode(204)
  async saveLayout(
    @Body() body: RoutineLayoutRequest,
    @CurrentUser() user: CurrentUserData,
  ): Promise<void> {
    await this.routineService.saveLayout(user.id, body);
  }

  @Post()
  @UseGuards(SubscriptionGuard)
  @RequireSubscription('create_routine')
  async create(
    @Body() routineRequestDto: RoutineRequestDto,
    @CurrentUser() user: CurrentUserData,
  ): Promise<RoutineResponse> {
    const created = await this.routineService.create(routineRequestDto, user.id);
    return mapRoutineToContract(created);
  }

  @Get()
  async findAll(
    @CurrentUser() user: CurrentUserData,
  ): Promise<RoutineResponse[]> {
    const routines = await this.routineService.findAll(user.id);
    return mapRoutineListToContract(routines);
  }

  @Put('reorder')
  @HttpCode(204)
  async reorderRoutines(
    @Body() body: { routineIds?: string[] },
    @CurrentUser() user: CurrentUserData,
  ): Promise<void> {
    await this.routineService.reorder(user.id, body?.routineIds ?? []);
  }

  @Get(':id')
  async findOne(
    @Param('id') id: string,
    @CurrentUser() user: CurrentUserData,
  ): Promise<RoutineResponse> {
    const routine = await this.routineService.findOneWithExercises(id, user.id);
    if (!routine) {
      throw new NotFoundException(`Rutina con id ${id} no encontrada`);
    }
    return mapRoutineToContract(routine);
  }

  @Put(':id')
  async updateRoutine(
    @Param('id') id: string,
    @Body() routineRequestDto: RoutineRequestDto,
    @CurrentUser() user: CurrentUserData,
  ): Promise<RoutineResponse> {
    const updated = await this.routineService.update(
      id,
      routineRequestDto,
      user.id,
    );
    return mapRoutineToContract(updated);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: CurrentUserData,
  ): Promise<void> {
    await this.routineService.remove(id, user.id);
  }

  @Post(':id/duplicate')
  async duplicateRoutine(
    @Param('id') id: string,
    @CurrentUser() user: CurrentUserData,
  ): Promise<RoutineResponse> {
    const duplicated = await this.routineService.duplicate(id, user.id);
    return mapRoutineToContract(duplicated);
  }

  @Post(':id/sessions')
  async addSession(
    @Param('id') id: string,
    @Body() dto: RoutineSessionRequestDto,
    @CurrentUser() user: CurrentUserData,
  ): Promise<RoutineSession> {
    const session = await this.routineService.addSession(
      { ...dto, routineId: id },
      user.id,
    );
    return mapSessionToContract(session);
  }

  @Get(':id/sessions')
  async getSessions(
    @Param('id') id: string,
    @CurrentUser() user: CurrentUserData,
  ): Promise<RoutineSession[]> {
    const sessions = await this.routineService.getSessions(id, user.id);
    return mapSessionListToContract(sessions);
  }
}
