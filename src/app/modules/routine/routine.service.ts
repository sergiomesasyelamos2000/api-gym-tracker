import {
  ExerciseEntity,
  RoutineEntity,
  RoutineExerciseEntity,
  RoutineFolderEntity,
  RoutineRequestDto,
  RoutineSessionEntity,
  RoutineSessionRequestDto,
  SetType,
  SetEntity,
} from '@app/entity-data-models';
import type {
  RoutineFolderResponse,
  RoutineLayoutRequest,
} from '@sergiomesasyelamos2000/shared';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Like, Repository } from 'typeorm';
import { mapFolderToContract } from './mappers/routine-contract.mapper';

type RoutineGlobalStats = {
  totalTime: number;
  totalWeight: number;
  completedSets: number;
};

@Injectable()
export class RoutineService {
  constructor(
    @InjectRepository(RoutineEntity)
    private readonly routineRepository: Repository<RoutineEntity>,
    @InjectRepository(RoutineFolderEntity)
    private readonly folderRepository: Repository<RoutineFolderEntity>,
    @InjectRepository(RoutineExerciseEntity)
    private readonly routineExerciseRepository: Repository<RoutineExerciseEntity>,
    @InjectRepository(ExerciseEntity)
    private readonly exerciseRepository: Repository<ExerciseEntity>,
    @InjectRepository(SetEntity)
    private readonly setRepository: Repository<SetEntity>,
    @InjectRepository(RoutineSessionEntity)
    private readonly sessionRepository: Repository<RoutineSessionEntity>,
  ) {}

  /** Next sortOrder for a new root item (folder or routine), shared space. */
  private async getNextTopSortOrder(userId: string): Promise<number> {
    const [routineMin, folderMin] = await Promise.all([
      this.routineRepository
        .createQueryBuilder('routine')
        .select('MIN(routine.sortOrder)', 'min')
        .where('routine.userId = :userId', { userId })
        .andWhere('routine.folderId IS NULL')
        .getRawOne<{ min: string | number | null }>(),
      this.folderRepository
        .createQueryBuilder('folder')
        .select('MIN(folder.sortOrder)', 'min')
        .where('folder.userId = :userId', { userId })
        .getRawOne<{ min: string | number | null }>(),
    ]);

    const mins = [routineMin?.min, folderMin?.min]
      .map(v => (v === null || v === undefined ? null : Number(v)))
      .filter((v): v is number => v !== null && !Number.isNaN(v));

    if (mins.length === 0) return 0;
    return Math.min(...mins) - 1;
  }

  async create(
    routineRequestDto: RoutineRequestDto,
    userId: string,
  ): Promise<RoutineEntity> {
    const sortOrder = await this.getNextTopSortOrder(userId);
    const routine = this.routineRepository.create({
      title: routineRequestDto.title,
      userId,
      sortOrder,
      folderId: null,
    });

    const savedRoutine = await this.routineRepository.save(routine);

    const routineExercises = routineRequestDto.exercises.map(
      async (exerciseDto, index) => {
        const exercise = await this.exerciseRepository.findOne({
          where: { id: exerciseDto.id },
        });
        if (!exercise) {
          throw new Error(`Ejercicio con id ${exerciseDto.id} no encontrado`);
        }

        const routineExercise = this.routineExerciseRepository.create({
          routine: savedRoutine,
          exercise,
          notes: exerciseDto.notes,
          restSeconds: exerciseDto.restSeconds,
          weightUnit: exerciseDto.weightUnit || 'kg',
          repsType: exerciseDto.repsType || 'reps',
          order: exerciseDto.order || index + 1,
          ...(exerciseDto.supersetWith && {
            supersetWith: exerciseDto.supersetWith,
          }), // 🔥 SOLUCIÓN
        });

        const savedRoutineExercise =
          await this.routineExerciseRepository.save(routineExercise);

        if (exerciseDto.sets && exerciseDto.sets.length > 0) {
          const sets = exerciseDto.sets.map(set =>
            this.setRepository.create({
              order: set.order,
              weight: set.weight,
              reps: set.reps,
              assistedReps: set.assistedReps,
              repsMin: set.repsMin,
              repsMax: set.repsMax,
              setType: (set.setType as SetType | undefined) || SetType.NORMAL,
              completed: set.completed ?? false,
              weightUnit: set.weightUnit || 'kg',
              repsType: set.repsType || 'reps',
              routineExercise: savedRoutineExercise,
            }),
          );

          await this.setRepository.save(sets);
        }

        return savedRoutineExercise;
      },
    );

    await Promise.all(routineExercises);

    const fullRoutine = await this.routineRepository.findOne({
      where: { id: savedRoutine.id },
      relations: {
        routineExercises: {
          exercise: true,
          sets: true,
        },
      },
      order: {
        routineExercises: {
          order: 'ASC',
        },
      },
    });

    if (!fullRoutine) {
      throw new Error(
        `Rutina con id ${savedRoutine.id} no encontrada tras crearla`,
      );
    }

    return fullRoutine;
  }
  async findOneWithExercises(
    id: string,
    userId: string,
  ): Promise<RoutineEntity | null> {
    return await this.routineRepository
      .createQueryBuilder('routine')
      .leftJoinAndSelect('routine.routineExercises', 'routineExercise')
      .leftJoinAndSelect('routineExercise.sets', 'set')
      .leftJoin('routineExercise.exercise', 'exercise')
      .addSelect([
        'exercise.id',
        'exercise.name',
        'exercise.imageUrl',
        'exercise.giftUrl',
        'exercise.videoUrl',
        'exercise.targetMuscles',
        'exercise.equipments',
        'exercise.bodyParts',
        'exercise.secondaryMuscles',
      ])
      .where('routine.id = :id', { id })
      .andWhere('routine.userId = :userId', { userId })
      .orderBy('routineExercise.order', 'ASC')
      .addOrderBy('set.order', 'ASC')
      .getOne();
  }

  async update(
    id: string,
    routineRequestDto: RoutineRequestDto,
    userId: string,
  ): Promise<RoutineEntity> {
    await this.routineRepository.update(id, {
      title: routineRequestDto.title,
    });

    const routine = await this.routineRepository.findOne({
      where: { id, userId },
    });
    if (!routine) throw new Error(`Rutina con id ${id} no encontrada`);

    // Remove previous routine_exercises and their sets explicitly by FK column.
    // Using relation criteria in delete can be unreliable depending on TypeORM translation.
    const existingRoutineExercises = await this.routineExerciseRepository.find({
      where: { routine: { id } },
      select: { id: true },
    });

    const existingRoutineExerciseIds = existingRoutineExercises
      .map(re => re.id)
      .filter((value): value is string => typeof value === 'string');

    if (existingRoutineExerciseIds.length > 0) {
      await this.setRepository
        .createQueryBuilder()
        .delete()
        .from(SetEntity)
        .where(`"routineExerciseId" IN (:...ids)`, {
          ids: existingRoutineExerciseIds,
        })
        .execute();
    }

    await this.routineExerciseRepository
      .createQueryBuilder()
      .delete()
      .from(RoutineExerciseEntity)
      .where(`"routineId" = :routineId`, { routineId: id })
      .execute();

    const newRoutineExercises = routineRequestDto.exercises.map(
      async (exerciseDto, index) => {
        const exercise = await this.exerciseRepository.findOne({
          where: { id: exerciseDto.id },
        });
        if (!exercise) {
          throw new Error(`Ejercicio con id ${exerciseDto.id} no encontrado`);
        }

        const routineExercise = this.routineExerciseRepository.create({
          routine,
          exercise,
          notes: exerciseDto.notes,
          restSeconds: exerciseDto.restSeconds,
          weightUnit: exerciseDto.weightUnit || 'kg',
          repsType: exerciseDto.repsType || 'reps',
          order: exerciseDto.order || index + 1,
          ...(exerciseDto.supersetWith && {
            supersetWith: exerciseDto.supersetWith,
          }), // 🔥 SOLUCIÓN
        });

        const savedRoutineExercise =
          await this.routineExerciseRepository.save(routineExercise);

        if (exerciseDto.sets && exerciseDto.sets.length > 0) {
          const sets = exerciseDto.sets.map(set =>
            this.setRepository.create({
              order: set.order,
              weight: set.weight,
              reps: set.reps,
              assistedReps: set.assistedReps,
              repsMin: set.repsMin,
              repsMax: set.repsMax,
              setType: (set.setType as SetType | undefined) || SetType.NORMAL,
              completed: set.completed ?? false,
              weightUnit: set.weightUnit || 'kg',
              repsType: set.repsType || 'reps',
              routineExercise: savedRoutineExercise,
            }),
          );

          await this.setRepository.save(sets);
        }

        return savedRoutineExercise;
      },
    );

    await Promise.all(newRoutineExercises);

    const updatedRoutine = await this.findOneWithExercises(id, userId);
    if (!updatedRoutine) {
      throw new Error(`Rutina con id ${id} no encontrada`);
    }
    return updatedRoutine;
  }

  async duplicate(id: string, userId: string): Promise<RoutineEntity> {
    const original = await this.findOneWithExercises(id, userId);
    if (!original) throw new Error(`Rutina con id ${id} no encontrada`);

    const baseTitle = original.title.replace(/\s\(\d+\)$/, '');
    const allCopies = await this.routineRepository.find({
      where: [{ title: baseTitle }, { title: Like(`${baseTitle} (%)`) }],
      select: { title: true },
    });

    let maxNumber = 1;
    allCopies.forEach(r => {
      const match = r.title.match(/\((\d+)\)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNumber) maxNumber = num;
      }
    });

    const newTitle = `${baseTitle} (${maxNumber + 1})`;

    const sortOrder = await this.getNextTopSortOrder(userId);
    const newRoutine = this.routineRepository.create({
      title: newTitle,
      userId,
      sortOrder,
    });
    const savedRoutine = await this.routineRepository.save(newRoutine);

    // 🔥 SOLUCIÓN SIMPLIFICADA - Exactamente como en create y update
    for (const re of original.routineExercises ?? []) {
      const exercise = await this.exerciseRepository.findOne({
        where: { id: re.exercise.id },
      });

      if (!exercise) {
        throw new Error(`Ejercicio con id ${re.exercise.id} no encontrado`);
      }

      // Crear routineExercise (igual que en create/update)
      const routineExercise = this.routineExerciseRepository.create({
        routine: savedRoutine,
        exercise,
        notes: re.notes,
        restSeconds: re.restSeconds,
        weightUnit: re.weightUnit || 'kg',
        repsType: re.repsType || 'reps',
        order: re.order || 0,
        ...(re.supersetWith && { supersetWith: re.supersetWith }),
      });

      const savedRoutineExercise =
        await this.routineExerciseRepository.save(routineExercise);

      // Crear sets (igual que en create/update)
      if (re.sets && re.sets.length > 0) {
        const sets = re.sets.map((set: SetEntity) => {
          // 🔥 Crear el objeto set igual que en create/update
          return this.setRepository.create({
            order: set.order,
            weight: set.weight,
            reps: set.reps,
            assistedReps: set.assistedReps,
            repsMin: set.repsMin,
            repsMax: set.repsMax,
            setType: (set.setType as SetType | undefined) || SetType.NORMAL,
            completed: false,
            weightUnit: set.weightUnit || 'kg',
            repsType: set.repsType || 'reps',
            routineExercise: savedRoutineExercise, // Esta es la entidad guardada
          });
        });

        await this.setRepository.save(sets);
      }
    }

    // Retornar rutina completa
    const fullRoutine = await this.routineRepository.findOne({
      where: { id: savedRoutine.id },
      relations: {
        routineExercises: {
          exercise: true,
          sets: true,
        },
      },
      order: {
        routineExercises: {
          order: 'ASC',
        },
      },
    });

    return fullRoutine || savedRoutine;
  }

  async findOne(id: string): Promise<RoutineEntity> {
    const routine = await this.routineRepository.findOne({
      where: { id },
      relations: {
        routineExercises: {
          exercise: true,
          sets: true,
        },
      },
    });
    if (!routine) {
      throw new Error(`Rutina con id ${id} no encontrada`);
    }
    return routine;
  }

  async findAll(userId: string): Promise<RoutineEntity[]> {
    return this.routineRepository.find({
      where: { userId },
      order: { sortOrder: 'ASC', createdAt: 'DESC' },
    });
  }

  async reorder(userId: string, routineIds: string[]): Promise<void> {
    if (!Array.isArray(routineIds) || routineIds.length === 0) {
      throw new BadRequestException('routineIds debe ser un array no vacío');
    }

    const uniqueIds = [...new Set(routineIds)];
    if (uniqueIds.length !== routineIds.length) {
      throw new BadRequestException('routineIds no debe contener duplicados');
    }

    const owned = await this.routineRepository.find({
      where: { userId, id: In(uniqueIds) },
      select: { id: true },
    });

    if (owned.length !== uniqueIds.length) {
      throw new BadRequestException(
        'Una o más rutinas no pertenecen al usuario actual',
      );
    }

    await this.routineRepository.manager.transaction(async manager => {
      await Promise.all(
        routineIds.map((id, index) =>
          manager.update(RoutineEntity, { id, userId }, { sortOrder: index }),
        ),
      );
    });
  }

  async remove(id: string, userId: string): Promise<void> {
    await this.routineRepository.delete({ id, userId });
  }

  async addSession(
    dto: RoutineSessionRequestDto,
    userId: string,
  ): Promise<RoutineSessionEntity> {
    const routine = await this.routineRepository.findOne({
      where: { id: dto.routineId, userId },
      select: { id: true },
    });

    if (!routine) throw new Error(`Rutina con id ${dto.routineId} no encontrada`);

    const exerciseIds = [
      ...new Set(
        (dto.exercises ?? [])
          .map(ex => ex.exerciseId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    const exerciseRows =
      exerciseIds.length > 0
        ? await this.exerciseRepository.find({
            where: { id: In(exerciseIds) },
            select: { id: true, name: true },
          })
        : [];
    const exerciseById = new Map(exerciseRows.map(row => [row.id, row]));

    // Persist set data only — never embed imageUrl/giftUrl blobs in session jsonb.
    const exercises = (dto.exercises ?? []).map(ex => {
      const exercise = exerciseById.get(ex.exerciseId);
      if (!exercise) {
        throw new Error(`Ejercicio con id ${ex.exerciseId} no encontrado`);
      }

      return {
        exerciseId: exercise.id,
        name: ex.name || ex.exerciseName || exercise.name,
        restSeconds: ex.restSeconds,
        sets: ex.sets,
      };
    });

    const session = this.sessionRepository.create({
      routine,
      exercises,
      totalTime: dto.totalTime,
      totalWeight: dto.totalWeight,
      completedSets: dto.completedSets,
      avgHeartRate: dto.avgHeartRate ?? null,
      maxHeartRate: dto.maxHeartRate ?? null,
      caloriesBurned: dto.caloriesBurned ?? null,
      healthMetricsSource: dto.healthMetricsSource ?? null,
    });

    return this.sessionRepository.save(session);
  }

  async getSessions(
    routineId: string,
    userId: string,
  ): Promise<RoutineSessionEntity[]> {
    return this.sessionRepository.find({
      where: { routine: { id: routineId, userId } },
      order: { createdAt: 'DESC' },
    });
  }

  async getAllSessions(userId: string): Promise<RoutineSessionEntity[]> {
    // Optimized: Single query with JOIN instead of 2 separate queries
    return this.sessionRepository
      .createQueryBuilder('session')
      .innerJoin('session.routine', 'routine')
      .addSelect(['routine.id', 'routine.title'])
      .where('routine.userId = :userId', { userId })
      .orderBy('session.createdAt', 'DESC')
      .getMany();
  }

  /**
   * Paginated session history. Cursor format: `${createdAt.toISOString()}|${id}`
   */
  async getAllSessionsPage(
    userId: string,
    options: { limit?: number; cursor?: string } = {},
  ): Promise<{
    items: RoutineSessionEntity[];
    nextCursor: string | null;
    hasMore: boolean;
  }> {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
    const qb = this.sessionRepository
      .createQueryBuilder('session')
      .innerJoin('session.routine', 'routine')
      .addSelect(['routine.id', 'routine.title'])
      .where('routine.userId = :userId', { userId })
      .orderBy('session.createdAt', 'DESC')
      .addOrderBy('session.id', 'DESC')
      .take(limit + 1);

    if (options.cursor) {
      const parsed = this.parseSessionCursor(options.cursor);
      if (!parsed) {
        throw new BadRequestException('Cursor de sesión inválido');
      }
      qb.andWhere(
        '(session.createdAt < :cursorCreatedAt OR (session.createdAt = :cursorCreatedAt AND session.id < :cursorId))',
        {
          cursorCreatedAt: parsed.createdAt,
          cursorId: parsed.id,
        },
      );
    }

    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last
        ? this.encodeSessionCursor(last.createdAt, last.id)
        : null;

    return { items, nextCursor, hasMore };
  }

  private encodeSessionCursor(createdAt: Date | string, id: string): string {
    const iso =
      createdAt instanceof Date ? createdAt.toISOString() : String(createdAt);
    return `${iso}|${id}`;
  }

  private parseSessionCursor(
    cursor: string,
  ): { createdAt: Date; id: string } | null {
    const sep = cursor.lastIndexOf('|');
    if (sep <= 0) return null;
    const createdAtRaw = cursor.slice(0, sep);
    const id = cursor.slice(sep + 1);
    const createdAt = new Date(createdAtRaw);
    if (!id || Number.isNaN(createdAt.getTime())) return null;
    return { createdAt, id };
  }

  /** Slim rows for macros/TDEE — avoids shipping full exercise JSON. */
  async getAllSessionBurnSummaries(
    userId: string,
  ): Promise<
    Array<{ id: string; createdAt: Date; caloriesBurned: number | null }>
  > {
    const rows = await this.sessionRepository
      .createQueryBuilder('session')
      .innerJoin('session.routine', 'routine')
      .select([
        'session.id',
        'session.createdAt',
        'session.caloriesBurned',
      ])
      .where('routine.userId = :userId', { userId })
      .orderBy('session.createdAt', 'DESC')
      .getMany();

    return rows.map(row => ({
      id: row.id,
      createdAt: row.createdAt,
      caloriesBurned: row.caloriesBurned ?? null,
    }));
  }

  async getGlobalStats(userId: string): Promise<RoutineGlobalStats> {
    // Optimized: Single query with SQL aggregation instead of 2 queries + in-memory aggregation
    const stats = await this.sessionRepository
      .createQueryBuilder('session')
      .innerJoin('session.routine', 'routine')
      .select('COALESCE(SUM(session.totalTime), 0)', 'totalTime')
      .addSelect('COALESCE(SUM(session.totalWeight), 0)', 'totalWeight')
      .addSelect('COALESCE(SUM(session.completedSets), 0)', 'completedSets')
      .where('routine.userId = :userId', { userId })
      .getRawOne();

    return {
      totalTime: parseInt(stats.totalTime) || 0,
      totalWeight: parseInt(stats.totalWeight) || 0,
      completedSets: parseInt(stats.completedSets) || 0,
    };
  }

  private async buildFolderResponses(
    userId: string,
    folders?: RoutineFolderEntity[],
  ): Promise<RoutineFolderResponse[]> {
    const folderRows =
      folders ??
      (await this.folderRepository.find({
        where: { userId },
        order: { sortOrder: 'ASC', createdAt: 'ASC' },
      }));

    if (folderRows.length === 0) return [];

    const folderIds = folderRows.map(f => f.id);
    const nested = await this.routineRepository.find({
      where: { userId, folderId: In(folderIds) },
      select: { id: true, folderId: true, sortOrder: true },
      order: { sortOrder: 'ASC' },
    });

    const byFolder = new Map<string, string[]>();
    folderIds.forEach(id => byFolder.set(id, []));
    nested.forEach(routine => {
      if (!routine.folderId) return;
      byFolder.get(routine.folderId)?.push(routine.id);
    });

    return folderRows.map(folder =>
      mapFolderToContract(folder, byFolder.get(folder.id) ?? []),
    );
  }

  async findFolders(userId: string): Promise<RoutineFolderResponse[]> {
    return this.buildFolderResponses(userId);
  }

  async createFolder(
    userId: string,
    title: string,
  ): Promise<RoutineFolderResponse> {
    const trimmed = (title || 'Grupo').trim() || 'Grupo';
    const sortOrder = await this.getNextTopSortOrder(userId);
    const folder = await this.folderRepository.save(
      this.folderRepository.create({
        title: trimmed,
        userId,
        sortOrder,
      }),
    );
    return mapFolderToContract(folder, []);
  }

  async renameFolder(
    userId: string,
    folderId: string,
    title: string,
  ): Promise<RoutineFolderResponse> {
    const folder = await this.folderRepository.findOne({
      where: { id: folderId, userId },
    });
    if (!folder) {
      throw new NotFoundException(`Carpeta con id ${folderId} no encontrada`);
    }
    folder.title = (title || 'Grupo').trim() || 'Grupo';
    const saved = await this.folderRepository.save(folder);
    const [response] = await this.buildFolderResponses(userId, [saved]);
    return response;
  }

  async deleteFolder(userId: string, folderId: string): Promise<void> {
    const folder = await this.folderRepository.findOne({
      where: { id: folderId, userId },
    });
    if (!folder) {
      throw new NotFoundException(`Carpeta con id ${folderId} no encontrada`);
    }

    await this.routineRepository.manager.transaction(async manager => {
      const maxRoot = await manager
        .createQueryBuilder(RoutineEntity, 'routine')
        .select('MAX(routine.sortOrder)', 'max')
        .where('routine.userId = :userId', { userId })
        .andWhere('routine.folderId IS NULL')
        .getRawOne<{ max: string | number | null }>();
      const maxFolder = await manager
        .createQueryBuilder(RoutineFolderEntity, 'folder')
        .select('MAX(folder.sortOrder)', 'max')
        .where('folder.userId = :userId', { userId })
        .andWhere('folder.id != :folderId', { folderId })
        .getRawOne<{ max: string | number | null }>();

      const maxes = [maxRoot?.max, maxFolder?.max]
        .map(v => (v === null || v === undefined ? -1 : Number(v)))
        .filter(v => !Number.isNaN(v));
      let next = (maxes.length ? Math.max(...maxes) : -1) + 1;

      const nested = await manager.find(RoutineEntity, {
        where: { userId, folderId },
        order: { sortOrder: 'ASC' },
      });

      for (const routine of nested) {
        await manager.update(
          RoutineEntity,
          { id: routine.id, userId },
          { folderId: null, sortOrder: next },
        );
        next += 1;
      }

      await manager.delete(RoutineFolderEntity, { id: folderId, userId });
    });
  }

  async saveLayout(
    userId: string,
    layout: RoutineLayoutRequest,
  ): Promise<void> {
    const rootOrder = layout?.rootOrder;
    const folders = layout?.folders;

    if (!Array.isArray(rootOrder) || !Array.isArray(folders)) {
      throw new BadRequestException('rootOrder y folders deben ser arrays');
    }

    const folderIds = folders.map(f => f.id);
    if (new Set(folderIds).size !== folderIds.length) {
      throw new BadRequestException('folders no debe contener ids duplicados');
    }

    const rootFolderIds = rootOrder
      .filter(item => item.type === 'folder')
      .map(item => item.id);
    const rootRoutineIds = rootOrder
      .filter(item => item.type === 'routine')
      .map(item => item.id);

    if (new Set(rootFolderIds).size !== rootFolderIds.length) {
      throw new BadRequestException('Las carpetas de rootOrder deben ser únicas');
    }
    if (new Set(rootRoutineIds).size !== rootRoutineIds.length) {
      throw new BadRequestException('Las rutinas de rootOrder deben ser únicas');
    }

    const folderIdSet = new Set(folderIds);
    if (
      rootFolderIds.length !== folderIds.length ||
      rootFolderIds.some(id => !folderIdSet.has(id))
    ) {
      throw new BadRequestException(
        'rootOrder folders must match folders payload exactly',
      );
    }

    const nestedRoutineIds = folders.flatMap(f => f.routineIds);
    if (new Set(nestedRoutineIds).size !== nestedRoutineIds.length) {
      throw new BadRequestException(
        'Una rutina no puede aparecer en varias carpetas',
      );
    }
    if (nestedRoutineIds.some(id => rootRoutineIds.includes(id))) {
      throw new BadRequestException(
        'Una rutina no puede estar a la vez en rootOrder y dentro de una carpeta',
      );
    }

    const allRoutineIds = [...rootRoutineIds, ...nestedRoutineIds];

    if (folderIds.length > 0) {
      const ownedFolders = await this.folderRepository.find({
        where: { userId, id: In(folderIds) },
        select: { id: true },
      });
      if (ownedFolders.length !== folderIds.length) {
        throw new BadRequestException(
          'Una o más carpetas no pertenecen al usuario actual',
        );
      }
    }

    if (allRoutineIds.length > 0) {
      const ownedRoutines = await this.routineRepository.find({
        where: { userId, id: In(allRoutineIds) },
        select: { id: true },
      });
      if (ownedRoutines.length !== allRoutineIds.length) {
        throw new BadRequestException(
          'Una o más rutinas no pertenecen al usuario actual',
        );
      }
    }

    const allOwnedRoutines = await this.routineRepository.find({
      where: { userId },
      select: { id: true },
    });
    const mentioned = new Set(allRoutineIds);
    if (allOwnedRoutines.some(r => !mentioned.has(r.id))) {
      throw new BadRequestException(
        'El layout debe incluir todas las rutinas del usuario',
      );
    }

    const allOwnedFolders = await this.folderRepository.find({
      where: { userId },
      select: { id: true },
    });
    const mentionedFolders = new Set(folderIds);
    const foldersToDelete = allOwnedFolders
      .map(f => f.id)
      .filter(id => !mentionedFolders.has(id));

    await this.routineRepository.manager.transaction(async manager => {
      await manager.update(RoutineEntity, { userId }, { folderId: null });

      if (foldersToDelete.length > 0) {
        await manager.delete(RoutineFolderEntity, {
          userId,
          id: In(foldersToDelete),
        });
      }

      for (const folder of folders) {
        const title = (folder.title || 'Grupo').trim() || 'Grupo';
        await manager.update(
          RoutineFolderEntity,
          { id: folder.id, userId },
          { title },
        );
      }

      for (let index = 0; index < rootOrder.length; index += 1) {
        const item = rootOrder[index];
        if (item.type === 'folder') {
          await manager.update(
            RoutineFolderEntity,
            { id: item.id, userId },
            { sortOrder: index },
          );
        } else {
          await manager.update(
            RoutineEntity,
            { id: item.id, userId },
            { folderId: null, sortOrder: index },
          );
        }
      }

      for (const folder of folders) {
        for (let index = 0; index < folder.routineIds.length; index += 1) {
          await manager.update(
            RoutineEntity,
            { id: folder.routineIds[index], userId },
            { folderId: folder.id, sortOrder: index },
          );
        }
      }
    });
  }
}
