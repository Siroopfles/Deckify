import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EN_LOCALE_PATH = path.resolve(__dirname, "../src/i18n/locales/en.ts");

/**
 * Extract all valid dot-path i18n keys from `export const en = { ... }` in src/i18n/locales/en.ts.
 */
function loadValidI18nKeys(localePath = EN_LOCALE_PATH) {
  const keys = new Set();
  if (!fs.existsSync(localePath)) {
    return keys;
  }
  const sourceText = fs.readFileSync(localePath, "utf8");
  const sourceFile = ts.createSourceFile(
    localePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
  );

  function getPropName(nameNode) {
    if (ts.isIdentifier(nameNode) || ts.isStringLiteral(nameNode) || ts.isNumericLiteral(nameNode)) {
      return nameNode.text;
    }
    return null;
  }

  function unwrapExpr(expr) {
    if (ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr) || ts.isParenthesizedExpression(expr)) {
      return unwrapExpr(expr.expression);
    }
    return expr;
  }

  function walkObject(objLiteral, prefix) {
    for (const prop of objLiteral.properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      const key = getPropName(prop.name);
      if (!key) continue;
      const fullKey = prefix ? `${prefix}.${key}` : key;
      const init = unwrapExpr(prop.initializer);
      if (ts.isObjectLiteralExpression(init)) {
        walkObject(init, fullKey);
      } else {
        keys.add(fullKey);
      }
    }
  }

  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "en" && node.initializer) {
      const init = unwrapExpr(node.initializer);
      if (ts.isObjectLiteralExpression(init)) {
        walkObject(init, "");
      }
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return keys;
}

const VALID_I18N_KEYS = loadValidI18nKeys();

const deckifyPlugin = {
  rules: {
    "valid-i18n-key": {
      meta: {
        type: "problem",
        docs: {
          description: "Enforce that t(...) calls use a valid dot-path key defined in src/i18n/locales/en.ts",
        },
        schema: [],
        messages: {
          unknownKey: "Unknown i18n key '{{key}}'. Add it to src/i18n/locales/en.ts or fix the key path.",
        },
      },
      create(context) {
        function checkTranslationCall(node) {
          const firstArg = node.arguments[0];
          if (!firstArg) return;

          let key = null;
          if (firstArg.type === "Literal" && typeof firstArg.value === "string") {
            key = firstArg.value;
          } else if (
            firstArg.type === "TemplateLiteral" &&
            firstArg.expressions.length === 0 &&
            firstArg.quasis.length === 1
          ) {
            key = firstArg.quasis[0].value.cooked;
          }

          if (key !== null && !VALID_I18N_KEYS.has(key)) {
            context.report({
              node: firstArg,
              messageId: "unknownKey",
              data: { key },
            });
          }
        }

        return {
          "CallExpression[callee.name='t']": checkTranslationCall,
          "CallExpression[callee.type='MemberExpression'][callee.property.name='t']": checkTranslationCall,
        };
      },
    },
    "no-flow-children-row": {
      meta: {
        type: "problem",
        docs: {
          description: "Ban flow-children='row' in favor of flow-children='horizontal' for GamepadUI spatial navigation",
        },
        schema: [],
        messages: {
          banRow: "Use flow-children='horizontal' for GamepadUI spatial navigation",
        },
      },
      create(context) {
        function reportRow(node) {
          context.report({ node, messageId: "banRow" });
        }

        return {
          "JSXAttribute[name.name='flow-children'][value.value='row']": reportRow,
          "JSXAttribute[name.name='flow-children'][value.type='JSXExpressionContainer'][value.expression.value='row']":
            reportRow,
        };
      },
    },
    "no-raw-img": {
      meta: {
        type: "problem",
        docs: {
          description: "Ban raw <img> JSX elements in favor of <DeckifyImage> for Steam CEF CSP Base64 proxying",
        },
        schema: [],
        messages: {
          banImg:
            "Use <DeckifyImage> for Steam CEF CSP Base64 proxying; raw <img> is only allowed inside DeckifyImage.tsx or test stubs with eslint-disable-next-line",
        },
      },
      create(context) {
        return {
          "JSXOpeningElement[name.name='img']"(node) {
            context.report({ node, messageId: "banImg" });
          },
        };
      },
    },
  },
};

export default deckifyPlugin;
