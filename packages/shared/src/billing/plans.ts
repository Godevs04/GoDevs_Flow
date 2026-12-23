/**
 * Plans a customer cannot start or move to on their own. TeamGoDevs can still assign them.
 * Enterprise is by enquiry. Professional is held back until what it promises is built and tested.
 */
const NOT_SELF_SERVICE: readonly string[] = ['enterprise', 'professional'];
export const isSelfServicePlan = (code: string) => !NOT_SELF_SERVICE.includes(code);

/**
 * Parts of an included module that a plan leaves out. Starter brings basic purchasing (suppliers, receiving goods, paying them)
 * so that every trade works; purchase orders and their approval come with Growth. The API refuses these, not only the screens.
 */
const PLAN_HOLDS_BACK: Record<string, readonly string[]> = { starter: ['purchasing.order.'] };
export const heldBackBy = (planCode: string | null | undefined): readonly string[] => PLAN_HOLDS_BACK[planCode ?? ''] ?? [];

/** Industry packs being prepared for launch. Nothing is advertised as available until this says so. */
export const LAUNCH_INDUSTRIES = ['Retail and boutique', 'Small supermarket and grocery', 'Electronics and appliances'] as const;
export const INDUSTRY_PACKS_READY = false;
