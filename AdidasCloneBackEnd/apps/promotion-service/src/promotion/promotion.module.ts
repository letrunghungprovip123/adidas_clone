import {Module} from '@nestjs/common';
import {PromotionDatabase} from './database';
import {PromotionService} from './promotion.service';
import {PromotionHealthController,PromotionRmqController} from './transport';
import {PromotionGrpcController} from './promotion.grpc.controller';
import {PromotionExpiryWorker} from './workers';
@Module({
 controllers:[PromotionHealthController,PromotionRmqController,PromotionGrpcController],
 providers:[PromotionDatabase,PromotionService,PromotionExpiryWorker],
 exports:[PromotionDatabase,PromotionService]
})
export class PromotionModule{}
