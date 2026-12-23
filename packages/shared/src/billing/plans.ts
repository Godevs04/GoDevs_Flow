/** Can this organisation raise purchase orders at all, whoever is asking? */
export const ordersInPlan = (heldBack: readonly string[] | undefined) => !heldBack?.includes('purchasing.order.');

/** Industry packs being prepared for launch. Nothing is advertised as available until this says so. */
export const LAUNCH_INDUSTRIES = ['Retail and boutique', 'Small supermarket and grocery', 'Electronics and appliances'] as const;
export const INDUSTRY_PACKS_READY = false;
