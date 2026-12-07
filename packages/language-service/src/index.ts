import type { LanguageServicePlugin } from '@volar/language-service';
import { createInlineStylePlugin } from './inlineStyle';
import { createTemplateExpressionPlugin } from './templateExpression';
import { createResourcePathPlugin } from './resourcePath';
import { createAttributeHoverPlugin } from './attributeHover';
import { createCssResourcePlugin } from './cssResource';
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
import { createScriptLintPlugin } from './scriptLint';
import { createGlobalApiPlugin } from './globalApi';
import { createModuleApiPlugin } from './moduleApi';
import { createModelDirectivePlugin } from './modelDirective';
import { createSlotPlugin } from './slot';
import { createEventHandlerPlugin } from './eventHandler';
import { createIdDiagnosticPlugin } from './idDiagnostic';
import { createClassStylePlugin } from './classStyle';
import { createCssDiagnosticPlugin } from './cssDiagnostic';
import { createStyleBlockPlugin } from './styleBlock';
import { createBlockLangPlugin } from './blockLang';
import { createStyleVariablesPlugin } from './styleVariables';
import { createScriptSymbolsPlugin } from './symbols';
import { createInlayHintsPlugin } from './inlayHints';
import { createSemanticTokensPlugin } from './semanticTokens';
import { createTemplateFormatPlugin } from './templateFormat';

export { createQuickAppCssDataProvider, createQuickAppHtmlDataProvider } from './providers';
export { withTagAutoClose } from './tagCompletion';
export { withCssPropertyDefaults } from './cssCompletion';
export { isDiagnosticEnabled, updateDiagnosticSettings } from './config';
export type { DiagnosticSettings } from './config';
export * from './data';
export * from './customData';
export {
	isRemoteResource,
	readResourceDirectory,
	resolveCompletionTarget,
	resolveResourcePath,
	resolveResourceRoot,
	resourceExtensions,
	RESOURCE_RULES,
} from './resourcePaths';

export function createQuickAppServicePlugins(): LanguageServicePlugin[] {
	return [
		createInlineStylePlugin(),
		createTemplateExpressionPlugin(),
		createResourcePathPlugin(),
		createAttributeHoverPlugin(),
		createCssResourcePlugin(),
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
		createScriptLintPlugin(),
		createGlobalApiPlugin(),
		createModuleApiPlugin(),
		createModelDirectivePlugin(),
		createSlotPlugin(),
		createEventHandlerPlugin(),
		createIdDiagnosticPlugin(),
		createClassStylePlugin(),
		createCssDiagnosticPlugin(),
		createStyleBlockPlugin(),
		createBlockLangPlugin(),
		createStyleVariablesPlugin(),
		createScriptSymbolsPlugin(),
		createInlayHintsPlugin(),
		createSemanticTokensPlugin(),
		createTemplateFormatPlugin(),
	];
}

