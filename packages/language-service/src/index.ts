import type { LanguageServicePlugin } from '@volar/language-service';
import { createInlineStylePlugin } from './inlineStyle';
import { createTemplateExpressionPlugin } from './templateExpression';
import { createResourcePathPlugin } from './resourcePath';
import { createEventDefinitionPlugin } from './eventDefinition';
import { createEmptyAttributePlugin } from './emptyAttribute';
import { createCustomComponentPlugin } from './customComponent';
import { createTagDiagnosticPlugin } from './tagDiagnostic';
import { createDirectiveDiagnosticPlugin } from './directiveDiagnostic';
import { createScriptApiPlugin } from './scriptApi';
import { createPropsDiagnosticPlugin } from './propsDiagnostic';
import { createComputedPlugin } from './computed';
import { createDirectivesPlugin } from './directives';
import { createScriptRulesPlugin } from './scriptRules';
import { createScriptTypesPlugin } from './scriptTypes';
import { createGlobalApiPlugin } from './globalApi';
import { createModuleApiPlugin } from './moduleApi';
import { createModelDirectivePlugin } from './modelDirective';
import { createSlotPlugin } from './slot';
import { createEventHandlerPlugin } from './eventHandler';
import { createIdDiagnosticPlugin } from './idDiagnostic';
import { createClassStylePlugin } from './classStyle';
import { createCssDiagnosticPlugin } from './cssDiagnostic';
import { createScriptSymbolsPlugin } from './symbols';
import { createInlayHintsPlugin } from './inlayHints';
import { createSemanticTokensPlugin } from './semanticTokens';

export { createQuickAppCssDataProvider, createQuickAppHtmlDataProvider } from './providers';
export { withTagAutoClose } from './tagCompletion';
export { withCssPropertyDefaults } from './cssCompletion';
export { isDiagnosticEnabled, updateDiagnosticSettings } from './config';
export type { DiagnosticSettings } from './config';
export * from './data';

export function createQuickAppServicePlugins(): LanguageServicePlugin[] {
	return [
		createInlineStylePlugin(),
		createTemplateExpressionPlugin(),
		createResourcePathPlugin(),
		createEventDefinitionPlugin(),
		createEmptyAttributePlugin(),
		createCustomComponentPlugin(),
		createTagDiagnosticPlugin(),
		createDirectiveDiagnosticPlugin(),
		createScriptApiPlugin(),
		createPropsDiagnosticPlugin(),
		createComputedPlugin(),
		createDirectivesPlugin(),
		createScriptRulesPlugin(),
		createScriptTypesPlugin(),
		createGlobalApiPlugin(),
		createModuleApiPlugin(),
		createModelDirectivePlugin(),
		createSlotPlugin(),
		createEventHandlerPlugin(),
		createIdDiagnosticPlugin(),
		createClassStylePlugin(),
		createCssDiagnosticPlugin(),
		createScriptSymbolsPlugin(),
		createInlayHintsPlugin(),
		createSemanticTokensPlugin(),
	];
}

