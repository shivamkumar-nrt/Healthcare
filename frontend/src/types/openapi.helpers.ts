import type { operations } from "@/types/openapi.generated";

type JsonResponse<T> = T extends {
  responses: { 200: { content: { "application/json": infer R } } };
}
  ? R
  : never;

type JsonRequest<T> = T extends {
  requestBody: { content: { "application/json": infer R } };
}
  ? R
  : never;

export type ApiOperationEnvelope<K extends keyof operations> = JsonResponse<
  operations[K]
>;

export type ApiOperationData<K extends keyof operations> =
  ApiOperationEnvelope<K> extends { data: infer D } ? D : never;

export type ApiOperationRequest<K extends keyof operations> = JsonRequest<
  operations[K]
>;

export type ApiOperationPaginated<K extends keyof operations> =
  ApiOperationEnvelope<K> extends {
    data: infer D extends unknown[];
    meta: infer M;
    links: infer L;
  }
    ? { data: D; meta: M; links: L }
    : never;
