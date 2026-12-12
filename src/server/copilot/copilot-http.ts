import "server-only";

import { energyRecordErrorResponse } from "@/server/energy-records/energy-record-http";
import { financeErrorResponse } from "@/server/finance/finance-http";
import { withKnowledgeRoute } from "@/server/knowledge/knowledge-http";
import { workOrderErrorResponse } from "@/server/work-orders/work-order-http";

import { aiErrorResponse } from "@/server/ai/ai-http";

export {
  knowledgeJson as copilotJson,
  readJsonBody,
  validationFailure,
} from "@/server/knowledge/knowledge-http";

type KnowledgeRouteHandler<C> = Parameters<typeof withKnowledgeRoute<C>>[1];

/**
 * Copilot and draft routes: the same gates as every other route (origin,
 * session, first-login password gate, generic 503). Errors from the services
 * a confirmed draft writes through keep their own messages.
 */
export function withCopilotRoute<C>(
  options: { failureMessage: string },
  handler: KnowledgeRouteHandler<C>,
) {
  return withKnowledgeRoute<C>(
    { adminOnly: false, failureMessage: options.failureMessage },
    async (input) => {
      try {
        return await handler(input);
      } catch (error) {
        const response =
          aiErrorResponse(error) ??
          energyRecordErrorResponse(error) ??
          financeErrorResponse(error) ??
          workOrderErrorResponse(error);
        if (response) return response;
        throw error;
      }
    },
  );
}
