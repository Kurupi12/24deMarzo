import { NextResponse } from 'next/server';
import { DashboardService } from '@/modules/dashboard/services/dashboard.service';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { getSessionUser } from '@/lib/auth/session';
import { isDirectionRole } from '@/lib/auth/permissions';

export const dynamic = 'force-dynamic';

const dashboardService = new DashboardService();

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json(
        createErrorResponse('No autenticado.', 'UNAUTHORIZED'),
        { status: 401 }
      );
    }
    if (!isDirectionRole(sessionUser.role)) {
      return NextResponse.json(
        createErrorResponse('El Dashboard Central está reservado a Dirección.', 'FORBIDDEN'),
        { status: 403 }
      );
    }

    const metrics = await dashboardService.getExecutiveMetrics();
    return NextResponse.json(createSuccessResponse(metrics));
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message, 'DASHBOARD_METRICS_ERROR'),
      { status: 500 }
    );
  }
}

