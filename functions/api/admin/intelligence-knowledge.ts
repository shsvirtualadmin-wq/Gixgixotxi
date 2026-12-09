import { retiredIntelligenceResponse } from '../../_utils/retiredIntelligence';

export const onRequest = ({ request }: { request: Request }) => retiredIntelligenceResponse(request);
