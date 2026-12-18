import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const protoLoader = require('@grpc/proto-loader');
const grpc = require('@grpc/grpc-js');

const { CatalogGrpcController } = require('../dist/apps/catalog-service/src/catalog/catalog.grpc.controller.js');
const { CatalogGrpcClient } = require('../dist/libs/service-clients/src/catalog-grpc.client.js');
const { COMMANDS } = require('../dist/libs/contracts/src/index.js');

test('gRPC Milestone 1: Proto schema & Controller & Client validation', async t => {
  await t.test('catalog.proto loads cleanly without syntax or package errors', () => {
    const protoPath = join(process.cwd(), 'libs/contracts/proto/catalog.proto');
    const packageDefinition = protoLoader.loadSync(protoPath, {
      keepCase: true,
      longs: String,
      enums: String,
      defaults: true,
      oneofs: true
    });
    const loadedPackage = grpc.loadPackageDefinition(packageDefinition);

    assert.ok(loadedPackage.adidas);
    assert.ok(loadedPackage.adidas.catalog);
    assert.ok(loadedPackage.adidas.catalog.v1);
    assert.ok(loadedPackage.adidas.catalog.v1.CatalogGrpcService);
  });

  await t.test('CatalogGrpcController delegates to service and returns valid data_json', async () => {
    const mockCatalogService = {
      detail: async (id) => ({ id, name: 'Ultraboost Light', price_vnd: 4500000 }),
      list: async (query) => [{ id: 1, name: 'Stan Smith' }],
      categories: async () => [{ id: 1, name: 'Shoes', slug: 'shoes' }]
    };
    const mockSearch = {
      search: async (q) => ({ total: 1, hits: [{ id: 1 }] })
    };
    const mockMedia = {
      createReview: async () => ({ id: 99, rating: 5 })
    };

    const controller = new CatalogGrpcController(mockCatalogService, mockSearch, mockMedia);

    // Test getProduct
    const productRes = await controller.getProduct({ id: 42 });
    assert.equal(productRes.ok, true);
    const parsedProduct = JSON.parse(productRes.data_json);
    assert.equal(parsedProduct.id, 42);
    assert.equal(parsedProduct.name, 'Ultraboost Light');

    // Test getCategories
    const catRes = await controller.getCategories();
    assert.equal(catRes.ok, true);
    const parsedCats = JSON.parse(catRes.data_json);
    assert.equal(parsedCats[0].name, 'Shoes');

    // Test searchProducts
    const searchRes = await controller.searchProducts({ q: 'boost' });
    assert.equal(searchRes.ok, true);
    const parsedSearch = JSON.parse(searchRes.data_json);
    assert.equal(parsedSearch.total, 1);
  });

  await t.test('CatalogGrpcClient correctly registers canHandle for catalog read methods', () => {
    const client = new CatalogGrpcClient();

    // With gRPC disabled or uninitialized
    assert.equal(client.canHandle(COMMANDS.catalogProductGet), false);

    // Mock service attached
    client.service = {
      getProduct: () => {},
      listProducts: () => {},
      searchProducts: () => {},
      getCategories: () => {},
      getReviews: () => {}
    };

    assert.equal(client.canHandle(COMMANDS.catalogProductGet), true);
    assert.equal(client.canHandle(COMMANDS.catalogProductList), true);
    assert.equal(client.canHandle(COMMANDS.catalogProductSearch), true);
    assert.equal(client.canHandle(COMMANDS.catalogCategoriesGet), true);
    // Non-catalog command must not be handled
    assert.equal(client.canHandle('customer.profile.get.v1'), false);
  });
});
