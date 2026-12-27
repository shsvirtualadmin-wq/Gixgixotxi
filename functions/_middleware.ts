import { routeRequest } from './_utils/routeRequest';

// Runs before the catch-all and API functions, including social crawler previews.
export const onRequest = async (context: Parameters<typeof routeRequest>[0]) => {
  const response = await routeRequest(context);
  return response || context.next();
};
