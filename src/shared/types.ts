// 共享类型定义
export interface UxDocument {
  template: string;
  style: string;
  script: string;
}

export interface ManifestConfig {
  features?: string[];
  router?: {
    entry?: string;
    pages?: Record<string, any>;
  };
}

export interface SystemFeature {
  name: string;
  description: string;
}
