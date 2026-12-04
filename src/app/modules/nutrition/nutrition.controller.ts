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
  ) {
    return this.nutritionService.chat(text, history, user.id);
  }

  @Get('usage')
  async getChatUsage(@CurrentUser() user: CurrentUserData) {
    return this.nutritionService.getChatUsage(user.id);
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
    return this.productService.scanCode(body.code, user.id);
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

  @Get('profile')
  async getUserProfile(@CurrentUser() user: CurrentUserData) {
    return this.profileService.getUserProfile(user.id);
  }

  @Post('profile')
  async createUserProfile(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateUserNutritionProfileDto,
  ) {
    try {
      dto.userId = user.id;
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

  @Put('profile')
  async updateUserProfile(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: UpdateUserNutritionProfileDto,
  ) {
    return this.profileService.updateUserProfile(user.id, dto);
  }

  @Put('profile/goals')
  async updateMacroGoals(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: UpdateMacroGoalsDto,
  ) {
    return this.profileService.updateMacroGoals(user.id, dto);
  }

  // ==================== FOOD DIARY ENDPOINTS ====================

  @Post('diary')
  async addFoodEntry(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateFoodEntryDto,
  ) {
    dto.userId = user.id;
    return this.diaryService.addFoodEntry(dto);
  }

  // Static diary routes before :date
  @Get('diary/weekly')
  async getWeeklySummary(
    @CurrentUser() user: CurrentUserData,
    @Query('startDate') startDate: string,
  ) {
    return this.diaryService.getWeeklySummary(user.id, startDate);
  }

  @Get('diary/monthly')
  async getMonthlySummary(
    @CurrentUser() user: CurrentUserData,
    @Query('year') year: number,
    @Query('month') month: number,
  ) {
    return this.diaryService.getMonthlySummary(user.id, year, month);
  }

  @Get('diary/:date')
  async getDailyEntries(
    @CurrentUser() user: CurrentUserData,
    @Param('date') date: string,
  ) {
    return this.diaryService.getDailyEntries(user.id, date);
  }

  @Put('diary/:entryId')
  async updateFoodEntry(
    @Param('entryId') entryId: string,
    @Body() dto: UpdateFoodEntryDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.diaryService.updateFoodEntry(entryId, dto, user.id);
  }

  @Delete('diary/:entryId')
  async deleteFoodEntry(
    @Param('entryId') entryId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.diaryService.deleteFoodEntry(entryId, user.id);
  }

  // ==================== SHOPPING LIST ENDPOINTS ====================

  @Post('shopping-list')
  async addToShoppingList(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateShoppingListItemDto,
  ) {
    dto.userId = user.id;
    return this.shoppingListService.addToShoppingList(dto);
  }

  @Get('shopping-list')
  async getShoppingList(@CurrentUser() user: CurrentUserData) {
    return this.shoppingListService.getShoppingList(user.id);
  }

  // Static deletes before :itemId
  @Delete('shopping-list/purchased')
  async clearPurchasedItems(@CurrentUser() user: CurrentUserData) {
    return this.shoppingListService.clearPurchasedItems(user.id);
  }

  @Delete('shopping-list/all')
  async clearShoppingList(@CurrentUser() user: CurrentUserData) {
    return this.shoppingListService.clearShoppingList(user.id);
  }

  @Put('shopping-list/:itemId/toggle')
  async togglePurchased(
    @CurrentUser() user: CurrentUserData,
    @Param('itemId') itemId: string,
  ) {
    return this.shoppingListService.togglePurchased(itemId, user.id);
  }

  @Put('shopping-list/:itemId')
  async updateShoppingListItem(
    @Param('itemId') itemId: string,
    @Body() dto: UpdateShoppingListItemDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.shoppingListService.updateShoppingListItem(
      itemId,
      dto,
      user.id,
    );
  }

  @Delete('shopping-list/:itemId')
  async deleteShoppingListItem(
    @Param('itemId') itemId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.shoppingListService.deleteShoppingListItem(itemId, user.id);
  }

  // ==================== FAVORITES ENDPOINTS ====================

  @Post('favorites')
  async addFavorite(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateFavoriteProductDto,
  ) {
    dto.userId = user.id;
    return this.productService.addFavorite(dto);
  }

  @Get('favorites')
  async getFavorites(@CurrentUser() user: CurrentUserData) {
    return this.productService.getFavorites(user.id);
  }

  @Get('favorites/check/:productCode')
  async isFavorite(
    @CurrentUser() user: CurrentUserData,
    @Param('productCode') productCode: string,
  ) {
    return this.productService.isFavorite(user.id, productCode);
  }

  @Get('favorites/search')
  async searchFavorites(
    @CurrentUser() user: CurrentUserData,
    @Query('query') query: string,
  ) {
    return this.productService.searchFavorites(user.id, query);
  }

  @Delete('favorites/product/:productCode')
  async removeFavoriteByProductCode(
    @CurrentUser() user: CurrentUserData,
    @Param('productCode') productCode: string,
  ) {
    return this.productService.removeFavoriteByProductCode(
      user.id,
      productCode,
    );
  }

  // ==================== CUSTOM PRODUCTS ENDPOINTS ====================

  @Post('custom-products')
  @UseGuards(SubscriptionGuard)
  @RequireSubscription('create_custom_product')
  async createCustomProduct(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateCustomProductDto,
  ) {
    dto.userId = user.id;
    return this.productService.createCustomProduct(dto);
  }

  @Get('custom-products')
  async getCustomProducts(@CurrentUser() user: CurrentUserData) {
    return this.productService.getCustomProducts(user.id);
  }

  @Get('custom-products/search')
  async searchCustomProducts(
    @CurrentUser() user: CurrentUserData,
    @Query('query') query: string,
  ) {
    return this.productService.searchCustomProducts(user.id, query);
  }

  @Get('custom-products/:productId')
  async getCustomProductById(
    @CurrentUser() user: CurrentUserData,
    @Param('productId') productId: string,
  ) {
    return this.productService.getCustomProductById(user.id, productId);
  }

  @Put('custom-products/:productId')
  async updateCustomProduct(
    @Param('productId') productId: string,
    @Body() dto: UpdateCustomProductDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.productService.updateCustomProduct(productId, dto, user.id);
  }

  @Delete('custom-products/:productId')
  async deleteCustomProduct(
    @Param('productId') productId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.productService.deleteCustomProduct(productId, user.id);
  }

  // ==================== CUSTOM MEALS ENDPOINTS ====================

  @Post('custom-meals')
  @UseGuards(SubscriptionGuard)
  @RequireSubscription('create_custom_meal')
  async createCustomMeal(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateCustomMealDto,
  ) {
    dto.userId = user.id;
    return this.mealService.createCustomMeal(dto);
  }

  @Get('custom-meals')
  async getCustomMeals(@CurrentUser() user: CurrentUserData) {
    return this.mealService.getCustomMeals(user.id);
  }

  @Get('custom-meals/search')
  async searchCustomMeals(
    @CurrentUser() user: CurrentUserData,
    @Query('query') query: string,
  ) {
    return this.mealService.searchCustomMeals(user.id, query);
  }

  @Get('custom-meals/:mealId')
  async getCustomMealById(
    @CurrentUser() user: CurrentUserData,
    @Param('mealId') mealId: string,
  ) {
    return this.mealService.getCustomMealById(user.id, mealId);
  }

  @Put('custom-meals/:mealId')
  async updateCustomMeal(
    @Param('mealId') mealId: string,
    @Body() dto: UpdateCustomMealDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.mealService.updateCustomMeal(mealId, dto, user.id);
  }

  @Delete('custom-meals/:mealId')
  async deleteCustomMeal(
    @Param('mealId') mealId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.mealService.deleteCustomMeal(mealId, user.id);
  }

  @Post('custom-meals/:mealId/duplicate')
  async duplicateCustomMeal(
    @Param('mealId') mealId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.mealService.duplicateCustomMeal(mealId, user.id);
  }

  // ==================== NUTRITION PLANS ENDPOINTS ====================

  @Post('plans/generate')
  async generateNutritionPlan(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: GenerateNutritionPlanDto,
  ) {
    dto.userId = user.id;
    return this.nutritionPlanService.generateFromAi(dto);
  }

  @Post('plans')
  async createNutritionPlan(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateNutritionPlanDto,
  ) {
    dto.userId = user.id;
    return this.nutritionPlanService.create(dto);
  }

  @Get('plans/active')
  async getActiveNutritionPlan(@CurrentUser() user: CurrentUserData) {
    return this.nutritionPlanService.findActiveByUser(user.id);
  }

  @Get('plans')
  async getNutritionPlans(@CurrentUser() user: CurrentUserData) {
    return this.nutritionPlanService.findAllByUser(user.id);
  }

  @Get('plans/:planId')
  async getNutritionPlanById(
    @CurrentUser() user: CurrentUserData,
    @Param('planId') planId: string,
  ) {
    return this.nutritionPlanService.findById(user.id, planId);
  }

  @Put('plans/:planId')
  async updateNutritionPlan(
    @Param('planId') planId: string,
    @Body() dto: UpdateNutritionPlanDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.nutritionPlanService.update(planId, dto, user.id);
  }

  @Put('plans/:planId/activate')
  async activateNutritionPlan(
    @Param('planId') planId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.nutritionPlanService.activate(planId, user.id);
  }

  @Delete('plans/:planId')
  async deleteNutritionPlan(
    @Param('planId') planId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.nutritionPlanService.delete(planId, user.id);
  }
}
