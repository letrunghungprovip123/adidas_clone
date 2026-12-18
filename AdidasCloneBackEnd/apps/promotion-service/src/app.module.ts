import {Module} from '@nestjs/common';
import {HealthModule} from '../../../libs/health/src/health.module';
import {PromotionModule} from './promotion/promotion.module';
@Module({imports:process.env.V2_PROMOTION_ENABLED==='true'?[PromotionModule]:[HealthModule]})
export class AppModule{}
