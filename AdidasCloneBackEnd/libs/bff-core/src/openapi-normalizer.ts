import type { OpenAPIObject, OperationObject, ParameterObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';

const CANONICAL_PATH_PREFIXES = ['/api/v1/', '/health/'];

function isCanonicalPath(path: string): boolean {
  if (path === '/api/v1/auth/signup') return false;
  return CANONICAL_PATH_PREFIXES.some(prefix => path.startsWith(prefix));
}

function isParamObject(p: unknown): p is ParameterObject {
  return Boolean(p && typeof p === 'object' && 'name' in p && 'in' in p);
}

export function normalizeOpenApiDocument(doc: OpenAPIObject): OpenAPIObject {
  const cleanPaths: OpenAPIObject['paths'] = {};
  const httpMethods = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'] as const;

  for (const [path, pathItem] of Object.entries(doc.paths || {})) {
    if (!isCanonicalPath(path) || !pathItem) continue;

    const pathParamsInTemplate = new Set<string>(
      Array.from(path.matchAll(/\{([^}]+)\}/g)).map(m => m[1])
    );

    const nextPathItem = { ...pathItem };
    for (const method of httpMethods) {
      const op = nextPathItem[method] as OperationObject | undefined;
      if (!op) continue;

      const hasBearerSecurity = Array.isArray(op.security) && op.security.length > 0;

      if (Array.isArray(op.parameters)) {
        op.parameters = op.parameters.filter(param => {
          if (!isParamObject(param)) return true;
          if (param.in === 'path' && !pathParamsInTemplate.has(param.name)) {
            return false;
          }
          if (param.in === 'header' && param.name.toLowerCase() === 'authorization' && hasBearerSecurity) {
            return false;
          }
          return true;
        });

        const deduped = new Map<string, ParameterObject>();
        for (const param of op.parameters) {
          if (!isParamObject(param)) continue;
          const key = `${param.in}:${param.name.toLowerCase()}`;
          const prev = deduped.get(key);
          if (!prev || (prev.required === true && param.required === false) || (!prev.description && param.description)) {
            deduped.set(key, param);
          }
        }
        op.parameters = Array.from(deduped.values());
      }

      const responses = op.responses || {};
      for (const [code, resp] of Object.entries(responses)) {
        if (resp && typeof resp === 'object' && 'description' in resp && !resp.description) {
          resp.description =
            code === '200'
              ? 'Request succeeded'
              : code === '201'
                ? 'Resource created successfully'
                : `HTTP ${code} response`;
        }
      }
      if (!responses['400'] && (method === 'post' || method === 'patch' || method === 'put')) {
        responses['400'] = { description: 'Validation error or malformed request payload' };
      }
      if (hasBearerSecurity && !responses['401']) {
        responses['401'] = { description: 'Unauthorized — missing or invalid Bearer JWT' };
      }
      op.responses = responses;
    }

    cleanPaths[path] = nextPathItem;
  }

  doc.paths = cleanPaths;
  return doc;
}
