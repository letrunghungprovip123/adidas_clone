import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { COMMANDS } from '../../../../libs/contracts/src';
import { CurrentUser, Roles, type GatewayUser } from '../../../../libs/bff-core/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import {
  AdminReceiveReturnSwaggerDto,
  AdminReviewReturnSwaggerDto,
  AdminSettleReturnSwaggerDto,
  AdminUpdateOrderStatusSwaggerDto
} from '../swagger/admin.swagger';

@ApiTags('admin-orders')
@Roles('ADMIN')
@ApiBearerAuth()
@Controller()
export class AdminOrdersController {
  constructor(private readonly rmq: RmqClientService) {}

  // --- Orders Management ---

  @Get(['api/v1/admin/orders', 'orders/all-orders'])
  @ApiOperation({ summary: 'Admin list all customer orders' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '50' })
  @ApiResponse({ status: 200, description: 'Paginated list of all customer orders' })
  listAllOrders(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @CurrentUser() user?: GatewayUser
  ) {
    return this.rmq.order(
      COMMANDS.orderList,
      {
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 50
      },
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
  }

  @Get(['api/v1/admin/orders/:id', 'orders/all-orders/:id'])
  @ApiOperation({ summary: 'Admin get order detail' })
  @ApiParam({ name: 'id', example: '101', description: 'Order ID' })
  @ApiResponse({ status: 200, description: 'Full order details for OMS' })
  getOrder(
    @Param('id') id: string,
    @CurrentUser() user?: GatewayUser
  ) {
    return this.rmq.order(
      COMMANDS.orderGet,
      { order_id: Number(id) },
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
  }

  @Patch(['api/v1/admin/orders/:id/status', 'orders/:id/status'])
  @ApiOperation({ summary: 'Admin update order fulfillment status' })
  @ApiParam({ name: 'id', example: '101', description: 'Order ID' })
  @ApiBody({ type: AdminUpdateOrderStatusSwaggerDto })
  @ApiResponse({ status: 200, description: 'Order status transitioned and logged in order_status_history' })
  updateOrderStatus(
    @Param('id') id: string,
    @Body() body: { status: string; notes?: string; tracking_number?: string; carrier?: string },
    @CurrentUser() user?: GatewayUser
  ) {
    return this.rmq.order(
      COMMANDS.orderAdminStatusUpdate,
      {
        order_id: Number(id),
        status: body.status,
        notes: body.notes,
        tracking_number: body.tracking_number,
        carrier: body.carrier
      },
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
  }

  // --- Post-Delivery Return / RMA Admin OMS & 4-Service Settlement Saga ---

  @Get(['api/v1/admin/returns', 'admin/returns'])
  @ApiOperation({ summary: 'Admin list all RMA return requests with KPIs and filters' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '50' })
  @ApiQuery({ name: 'status', required: false, enum: ['REQUESTED', 'APPROVED', 'RECEIVED', 'REFUNDED', 'REJECTED'] })
  @ApiQuery({ name: 'q', required: false, description: 'Search by RMA code, order ID, or email' })
  @ApiResponse({ status: 200, description: 'Paginated RMA requests with summary KPIs' })
  listAdminReturns(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @CurrentUser() user?: GatewayUser
  ) {
    return this.rmq.order(
      COMMANDS.orderReturnAdminList,
      {
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 50,
        status: status || undefined,
        q: q || undefined
      },
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
  }

  @Get(['api/v1/admin/returns/:id', 'admin/returns/:id'])
  @ApiOperation({ summary: 'Admin get full RMA return request details and Saga checkpoints' })
  @ApiParam({ name: 'id', example: '1', description: 'RMA return ID' })
  @ApiResponse({ status: 200, description: 'Full RMA return request with 4-service Saga checkpoints' })
  getAdminReturn(
    @Param('id') id: string,
    @CurrentUser() user?: GatewayUser
  ) {
    return this.rmq.order(
      COMMANDS.orderReturnAdminGet,
      { return_id: Number(id) },
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
  }

  @Patch(['api/v1/admin/returns/:id/review', 'admin/returns/:id/review'])
  @ApiOperation({ summary: 'Admin approve (APPROVED) or reject (REJECTED) an RMA return request' })
  @ApiParam({ name: 'id', example: '1', description: 'RMA return ID' })
  @ApiBody({ type: AdminReviewReturnSwaggerDto })
  @ApiResponse({ status: 200, description: 'RMA request approved or rejected' })
  reviewAdminReturn(
    @Param('id') id: string,
    @Body() body: { action?: string; status?: string; admin_note?: string },
    @CurrentUser() user?: GatewayUser
  ) {
    return this.rmq.order(
      COMMANDS.orderReturnAdminReview,
      {
        return_id: Number(id),
        action: body?.action ?? body?.status,
        admin_note: body?.admin_note
      },
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
  }

  @Patch(['api/v1/admin/returns/:id/receive', 'admin/returns/:id/receive'])
  @ApiOperation({ summary: 'Admin confirm warehouse receipt of returned goods (RECEIVED)' })
  @ApiParam({ name: 'id', example: '1', description: 'RMA return ID' })
  @ApiBody({ type: AdminReceiveReturnSwaggerDto })
  @ApiResponse({ status: 200, description: 'Warehouse QC receipt confirmed' })
  receiveAdminReturn(
    @Param('id') id: string,
    @Body() body: { admin_note?: string },
    @CurrentUser() user?: GatewayUser
  ) {
    return this.rmq.order(
      COMMANDS.orderReturnAdminReceive,
      {
        return_id: Number(id),
        admin_note: body?.admin_note
      },
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
  }

  @Post(['api/v1/admin/returns/:id/settle', 'admin/returns/:id/settle'])
  @ApiOperation({ summary: 'Admin execute 4-Service Distributed RMA Settlement Saga (REFUNDED)' })
  @ApiParam({ name: 'id', example: '1', description: 'RMA return ID in RECEIVED status' })
  @ApiBody({ type: AdminSettleReturnSwaggerDto })
  @ApiResponse({ status: 201, description: '4-service Saga settled: payment refund, inventory restock, loyalty credit/clawback & notification' })
  settleAdminReturn(
    @Param('id') id: string,
    @Body() body: { admin_note?: string },
    @CurrentUser() user?: GatewayUser
  ) {
    return this.rmq.order(
      COMMANDS.orderReturnAdminSettle,
      {
        return_id: Number(id),
        admin_note: body?.admin_note
      },
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
  }
}
