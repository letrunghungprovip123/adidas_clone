import {Module} from '@nestjs/common';
import {CustomerDatabase} from './database';
import {CustomerService} from './customer.service';
import {CustomerHealthController,CustomerRmqController} from './transport';
import {CustomerGrpcController} from './customer.grpc.controller';
import {LoyaltyExpiryWorker} from './workers';
@Module({
 controllers:[CustomerHealthController,CustomerRmqController,CustomerGrpcController],
 providers:[CustomerDatabase,CustomerService,LoyaltyExpiryWorker],
 exports:[CustomerDatabase,CustomerService]
})
export class CustomerModule{}
