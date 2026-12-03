import {
  CreateCustomMealDto,
  CreateCustomProductDto,
  CreateFavoriteProductDto,
  CreateFoodEntryDto,
  CreateShoppingListItemDto,
  CreateUserNutritionProfileDto,
  CreateNutritionPlanDto,
  GenerateNutritionPlanDto,
  UpdateNutritionPlanDto,
  UpdateCustomMealDto,
  UpdateCustomProductDto,
  UpdateFoodEntryDto,
  UpdateMacroGoalsDto,
  UpdateShoppingListItemDto,
  UpdateUserNutritionProfileDto,
  BarcodeScanDto,
  RecognizeFoodResponseDto,
} from '@app/entity-data-models';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  InternalServerErrorException,
  Param,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth } from '@nestjs/swagger';
import {
  CurrentUser,
  CurrentUserData,
} from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SubscriptionGuard } from '../subscription/guards/subscription.guard';
import { RequireSubscription } from '../subscription/decorators/require-subscription.decorator';
import { NutritionService } from './nutrition.service';
import { ProductService } from './services/product.service';
import { MealService } from './services/meal.service';
import { DiaryService } from './services/diary.service';
import { ShoppingListService } from './services/shopping-list.service';
import { ProfileService } from './services/profile.service';
import { NutritionPlanService } from './services/nutrition-plan.service';
import { resolveNutritionUserId } from './nutrition-auth.util';

@Controller('nutrition')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class NutritionController {
  constructor(
    private nutritionService: NutritionService,
    private productService: ProductService,
    private mealService: MealService,
    private diaryService: DiaryService,
    private shoppingListService: ShoppingListService,
    private profileService: ProfileService,
    private nutritionPlanService: NutritionPlanService,
  ) {}

  @Post()
  async chat(
    @CurrentUser() user: CurrentUserData,
    @Body('text') text: string,
    @Body('history') history?: Array<{ role: string; content: string }>,
    @Body('userId') requestedUserId?: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.nutritionService.chat(text, history, userId);
  }

  @Get('usage/:userId')
  async getChatUsage(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.nutritionService.getChatUsage(userId);
  }

  @Post('photo')
  @UseInterceptors(FileInterceptor('file'))
  async analyzePhoto(
    @CurrentUser() _user: CurrentUserData,
    @UploadedFile() file: Express.Multer.File,
  ): Promise<RecognizeFoodResponseDto[]> {
    if (!file) {
      throw new BadRequestException('No se recibió ningún archivo');
    }
    const item = await this.nutritionService.recognizeFood(file);
    return Array.isArray(item) ? item : [item];
  }

  @Post('barcode')
  async scanBarcode(
    @CurrentUser() user: CurrentUserData,
    @Body() body: BarcodeScanDto,
  ) {
    const userId = resolveNutritionUserId(user.id, body.userId);
    return this.productService.scanCode(body.code, userId);
  }

  @Get('products/search')
  async searchProductsByName(
    @CurrentUser() _user: CurrentUserData,
    @Query('q') searchTerm: string,
    @Query('page') page: string = '1',
    @Query('pageSize') pageSize: string = '20',
    @Query('overlay') overlay: string = '0',
    @Query('brand') brand: string = '',
    @Query('phase') phase: string = 'full',
  ) {
    try {
      if (!searchTerm || searchTerm.trim().length === 0) {
        return {
          products: [],
          total: 0,
          incomplete: false,
        };
      }

      const pageNum = parseInt(page) || 1;
      const pageSizeNum = parseInt(pageSize) || 20;
      const includeOverlay = overlay === '1' || overlay === 'true';
      const searchPhase = phase === 'local' ? 'local' : 'full';

      return await this.productService.searchProductsByName(
        searchTerm.trim(),
        pageNum,
        pageSizeNum,
        includeOverlay,
        brand?.trim() || undefined,
        searchPhase,
      );
    } catch (error) {
      console.error('Error en controller searchProductsByName:', error);
      return {
        products: [],
        total: 0,
        incomplete: false,
      };
    }
  }

  @Get('products')
  async getAllProducts(
    @CurrentUser() _user: CurrentUserData,
    @Query('page') page: string = '1',
    @Query('pageSize') pageSize: string = '100',
    @Query('brand') brand: string = '',
  ) {
    try {
      const pageNum = parseInt(page) || 1;
      const pageSizeNum = parseInt(pageSize) || 100;

      return await this.productService.getAllProducts(
        pageNum,
        pageSizeNum,
        brand?.trim() || undefined,
      );
    } catch (error) {
      console.error('Error en controller getAllProducts:', error);
      return {
        products: [],
        total: 0,
      };
    }
  }

  @Get('products/:code')
  async getProductDetail(
    @CurrentUser() _user: CurrentUserData,
    @Param('code') code: string,
  ) {
    try {
      return await this.productService.getProductDetail(code);
    } catch (error) {
      console.error('Error en controller getProductDetail:', error);
      throw error;
    }
  }

  // ==================== USER PROFILE ENDPOINTS ====================

  @Get('profile/:userId')
  async getUserProfile(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.profileService.getUserProfile(userId);
  }

  @Post('profile')
  async createUserProfile(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateUserNutritionProfileDto,
  ) {
    try {
      dto.userId = resolveNutritionUserId(user.id, dto.userId);
      return await this.profileService.createUserProfile(dto);
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }

      throw new InternalServerErrorException(
        `Error al crear perfil de usuario: ${error.message}`,
      );
    }
  }

  @Put('profile/:userId')
  async updateUserProfile(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Body() dto: UpdateUserNutritionProfileDto,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.profileService.updateUserProfile(userId, dto);
  }

  @Put('profile/:userId/goals')
  async updateMacroGoals(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Body() dto: UpdateMacroGoalsDto,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.profileService.updateMacroGoals(userId, dto);
  }

  // ==================== FOOD DIARY ENDPOINTS ====================

  @Post('diary')
  async addFoodEntry(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateFoodEntryDto,
  ) {
    dto.userId = resolveNutritionUserId(user.id, dto.userId);
    return this.diaryService.addFoodEntry(dto);
  }

  // IMPORTANT: Specific routes (weekly, monthly) must come BEFORE generic routes (:date)
  @Get('diary/:userId/weekly')
  async getWeeklySummary(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Query('startDate') startDate: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.diaryService.getWeeklySummary(userId, startDate);
  }

  @Get('diary/:userId/monthly')
  async getMonthlySummary(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Query('year') year: number,
    @Query('month') month: number,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.diaryService.getMonthlySummary(userId, year, month);
  }

  @Get('diary/:userId/:date')
  async getDailyEntries(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Param('date') date: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.diaryService.getDailyEntries(userId, date);
  }

  @Put('diary/:entryId')
  async updateFoodEntry(
    @Param('entryId') entryId: string,
    @Body() dto: UpdateFoodEntryDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    const userId = resolveNutritionUserId(user.id, dto.userId);
    return this.diaryService.updateFoodEntry(entryId, dto, userId);
  }

  @Delete('diary/:entryId')
  async deleteFoodEntry(
    @Param('entryId') entryId: string,
    @CurrentUser() user: CurrentUserData,
    @Query('userId') requestedUserId?: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.diaryService.deleteFoodEntry(entryId, userId);
  }

  // ==================== SHOPPING LIST ENDPOINTS ====================

  @Post('shopping-list')
  async addToShoppingList(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateShoppingListItemDto,
  ) {
    dto.userId = resolveNutritionUserId(user.id, dto.userId);
    return this.shoppingListService.addToShoppingList(dto);
  }

  @Get('shopping-list/:userId')
  async getShoppingList(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.shoppingListService.getShoppingList(userId);
  }

  @Put('shopping-list/:itemId')
  async updateShoppingListItem(
    @Param('itemId') itemId: string,
    @Body() dto: UpdateShoppingListItemDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    const userId = resolveNutritionUserId(user.id, dto.userId);
    return this.shoppingListService.updateShoppingListItem(itemId, dto, userId);
  }

  @Put('shopping-list/:userId/:itemId/toggle')
  async togglePurchased(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Param('itemId') itemId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.shoppingListService.togglePurchased(itemId, userId);
  }

  @Delete('shopping-list/:itemId')
  async deleteShoppingListItem(
    @Param('itemId') itemId: string,
    @CurrentUser() user: CurrentUserData,
    @Query('userId') requestedUserId?: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.shoppingListService.deleteShoppingListItem(itemId, userId);
  }

  @Delete('shopping-list/:userId/purchased')
  async clearPurchasedItems(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.shoppingListService.clearPurchasedItems(userId);
  }

  @Delete('shopping-list/:userId/all')
  async clearShoppingList(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.shoppingListService.clearShoppingList(userId);
  }

  // ==================== FAVORITES ENDPOINTS ====================

  @Post('favorites')
  async addFavorite(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateFavoriteProductDto,
  ) {
    dto.userId = resolveNutritionUserId(user.id, dto.userId);
    return this.productService.addFavorite(dto);
  }

  @Get('favorites/:userId')
  async getFavorites(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.productService.getFavorites(userId);
  }

  @Get('favorites/:userId/check/:productCode')
  async isFavorite(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Param('productCode') productCode: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.productService.isFavorite(userId, productCode);
  }

  @Delete('favorites/:userId/product/:productCode')
  async removeFavoriteByProductCode(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Param('productCode') productCode: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.productService.removeFavoriteByProductCode(userId, productCode);
  }

  @Get('favorites/:userId/search')
  async searchFavorites(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Query('query') query: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.productService.searchFavorites(userId, query);
  }

  // ==================== CUSTOM PRODUCTS ENDPOINTS ====================

  @Post('custom-products')
  @UseGuards(SubscriptionGuard)
  @RequireSubscription('create_custom_product')
  async createCustomProduct(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateCustomProductDto,
  ) {
    dto.userId = resolveNutritionUserId(user.id, dto.userId);
    return this.productService.createCustomProduct(dto);
  }

  @Get('custom-products/:userId')
  async getCustomProducts(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.productService.getCustomProducts(userId);
  }

  @Get('custom-products/:userId/:productId')
  async getCustomProductById(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Param('productId') productId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.productService.getCustomProductById(userId, productId);
  }

  @Put('custom-products/:productId')
  async updateCustomProduct(
    @Param('productId') productId: string,
    @Body() dto: UpdateCustomProductDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    const userId = resolveNutritionUserId(user.id, dto.userId);
    return this.productService.updateCustomProduct(productId, dto, userId);
  }

  @Delete('custom-products/:productId')
  async deleteCustomProduct(
    @Param('productId') productId: string,
    @CurrentUser() user: CurrentUserData,
    @Query('userId') requestedUserId?: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.productService.deleteCustomProduct(productId, userId);
  }

  @Get('custom-products/:userId/search')
  async searchCustomProducts(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Query('query') query: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.productService.searchCustomProducts(userId, query);
  }

  // ==================== CUSTOM MEALS ENDPOINTS ====================

  @Post('custom-meals')
  @UseGuards(SubscriptionGuard)
  @RequireSubscription('create_custom_meal')
  async createCustomMeal(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateCustomMealDto,
  ) {
    dto.userId = resolveNutritionUserId(user.id, dto.userId);
    return this.mealService.createCustomMeal(dto);
  }

  @Get('custom-meals/:userId')
  async getCustomMeals(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.mealService.getCustomMeals(userId);
  }

  @Get('custom-meals/:userId/:mealId')
  async getCustomMealById(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Param('mealId') mealId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.mealService.getCustomMealById(userId, mealId);
  }

  @Put('custom-meals/:mealId')
  async updateCustomMeal(
    @Param('mealId') mealId: string,
    @Body() dto: UpdateCustomMealDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    const userId = resolveNutritionUserId(user.id, dto.userId);
    return this.mealService.updateCustomMeal(mealId, dto, userId);
  }

  @Delete('custom-meals/:mealId')
  async deleteCustomMeal(
    @Param('mealId') mealId: string,
    @CurrentUser() user: CurrentUserData,
    @Query('userId') requestedUserId?: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.mealService.deleteCustomMeal(mealId, userId);
  }

  @Post('custom-meals/:mealId/duplicate')
  async duplicateCustomMeal(
    @Param('mealId') mealId: string,
    @CurrentUser() user: CurrentUserData,
    @Query('userId') requestedUserId?: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.mealService.duplicateCustomMeal(mealId, userId);
  }

  @Get('custom-meals/:userId/search')
  async searchCustomMeals(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Query('query') query: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.mealService.searchCustomMeals(userId, query);
  }

  // ==================== NUTRITION PLANS ENDPOINTS ====================

  @Post('plans/generate')
  async generateNutritionPlan(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: GenerateNutritionPlanDto,
  ) {
    dto.userId = resolveNutritionUserId(user.id, dto.userId);
    return this.nutritionPlanService.generateFromAi(dto);
  }

  @Post('plans')
  async createNutritionPlan(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateNutritionPlanDto,
  ) {
    dto.userId = resolveNutritionUserId(user.id, dto.userId);
    return this.nutritionPlanService.create(dto);
  }

  @Get('plans/:userId/active')
  async getActiveNutritionPlan(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.nutritionPlanService.findActiveByUser(userId);
  }

  @Get('plans/:userId')
  async getNutritionPlans(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.nutritionPlanService.findAllByUser(userId);
  }

  @Get('plans/:userId/:planId')
  async getNutritionPlanById(
    @CurrentUser() user: CurrentUserData,
    @Param('userId') requestedUserId: string,
    @Param('planId') planId: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.nutritionPlanService.findById(userId, planId);
  }

  @Put('plans/:planId')
  async updateNutritionPlan(
    @Param('planId') planId: string,
    @Body() dto: UpdateNutritionPlanDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    const userId = resolveNutritionUserId(user.id, dto.userId);
    return this.nutritionPlanService.update(planId, dto, userId);
  }

  @Put('plans/:planId/activate')
  async activateNutritionPlan(
    @Param('planId') planId: string,
    @CurrentUser() user: CurrentUserData,
    @Query('userId') requestedUserId?: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.nutritionPlanService.activate(planId, userId);
  }

  @Delete('plans/:planId')
  async deleteNutritionPlan(
    @Param('planId') planId: string,
    @CurrentUser() user: CurrentUserData,
    @Query('userId') requestedUserId?: string,
  ) {
    const userId = resolveNutritionUserId(user.id, requestedUserId);
    return this.nutritionPlanService.delete(planId, userId);
  }
}
