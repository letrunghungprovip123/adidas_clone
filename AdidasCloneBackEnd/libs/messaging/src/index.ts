import { COMMAND_QUEUES, CONSUMER_QUEUES, EVENTS_EXCHANGE } from '../../contracts/src';

export const RABBITMQ_TOPOLOGY = Object.freeze({
  commands: COMMAND_QUEUES,
  eventsExchange: { name: EVENTS_EXCHANGE, type: 'topic', durable: true },
  consumers: CONSUMER_QUEUES,
  persistent: true,
  noAck: false,
  prefetch: 10
});

/** RabbitMQ exchange, queue, and routing-key topology contract. */
export interface PublishContext {
  correlation_id: string;
  causation_id?: string;
  actor_id?: string;
}
