/**
 * Shared API Response & Error Integration Contracts
 *
 * Used across all service adapters (ML Prediction, GIS, AI, and Core Data)
 * so mock implementations can be swapped with real REST/GraphQL backends
 * without modifying frontend UI components.
 */

export type ServiceMode = 'demo_mock' | 'live_api';

export interface ApiError {
  code: string;
  message: string;
  statusCode?: number;
  details?: Record<string, unknown>;
  timestamp: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T | null;
  error: ApiError | null;
  meta: {
    mode: ServiceMode;
    isDemoData: boolean;
    requestId: string;
    timestamp: string;
    notice?: string;
  };
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ServiceAdapterHealth {
  module: 'ml-prediction' | 'gis' | 'ai' | 'core';
  providerName: string;
  mode: ServiceMode;
  configured: boolean;
  isDemoData: boolean;
  notice: string;
}

export function createDemoSuccessResponse<T>(
  data: T,
  notice?: string,
): ApiResponse<T> {
  return {
    success: true,
    data,
    error: null,
    meta: {
      mode: 'demo_mock',
      isDemoData: true,
      requestId: `demo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      notice,
    },
  };
}

export function createLiveSuccessResponse<T>(
  data: T,
  notice?: string,
): ApiResponse<T> {
  return {
    success: true,
    data,
    error: null,
    meta: {
      mode: 'live_api',
      isDemoData: false,
      requestId: `live_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      notice,
    },
  };
}

export function createApiErrorResponse<T>(
  code: string,
  message: string,
  statusCode = 400,
): ApiResponse<T> {
  return {
    success: false,
    data: null,
    error: {
      code,
      message,
      statusCode,
      timestamp: new Date().toISOString(),
    },
    meta: {
      mode: 'demo_mock',
      isDemoData: true,
      requestId: `err_${Date.now().toString(36)}`,
      timestamp: new Date().toISOString(),
    },
  };
}
