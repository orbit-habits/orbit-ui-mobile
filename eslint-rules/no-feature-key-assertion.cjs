"use strict"

module.exports = {
  meta: {
    type: "problem",
    docs: { description: "Ban type assertions to FeatureKey" },
    schema: [],
    messages: {
      featureKeyAssertion: "Do not assert a type to FeatureKey. Add an approved key to the FeatureKey union with the flag:approved label.",
    },
  },
  create(context) {
    const names = new Set(["FeatureKey"])
    const hasFeatureKey = (node) => {
      if (!node) return false
      if (node.type === "TSTypeReference") {
        const { typeName } = node
        if ((typeName.type === "Identifier" && names.has(typeName.name)) || (typeName.type === "TSQualifiedName" && typeName.right.name === "FeatureKey")) return true
        return (node.typeArguments?.params ?? node.typeParameters?.params ?? []).some(hasFeatureKey)
      }
      if (node.type === "TSImportType") return (node.qualifier?.right?.name ?? node.qualifier?.name) === "FeatureKey"
      if (node.type === "TSUnionType" || node.type === "TSIntersectionType" || node.type === "TSTupleType") return (node.types ?? node.elementTypes ?? []).some(hasFeatureKey)
      return hasFeatureKey(node.elementType ?? node.typeAnnotation)
    }
    const check = (node) => { if (hasFeatureKey(node.typeAnnotation)) context.report({ node, messageId: "featureKeyAssertion" }) }
    return {
      ImportSpecifier(node) { if ((node.imported.name ?? node.imported.value) === "FeatureKey") names.add(node.local.name) },
      TSTypeAliasDeclaration(node) { if (hasFeatureKey(node.typeAnnotation)) names.add(node.id.name) },
      TSAsExpression: check,
      TSTypeAssertion: check,
    }
  },
}
