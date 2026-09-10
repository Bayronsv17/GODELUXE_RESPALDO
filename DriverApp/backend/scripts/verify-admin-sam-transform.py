"""Offline SAM expansion: checks generated role, permissions and resource scope."""
import copy
import json
import re
from pathlib import Path
import sys

import boto3
from samtranslator.parser.parser import Parser
from samtranslator.translator.translator import Translator
from samtranslator.yaml_helper import yaml_parse

before_path, after_path, report_path = map(Path, sys.argv[1:])
before = yaml_parse(before_path.read_text(encoding="utf-8"))
after = yaml_parse(after_path.read_text(encoding="utf-8"))
parameters = {key: definition.get("Default", "offline-validation") for key, definition in after["Parameters"].items()}
parameters.update({
    "CognitoIssuer": "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_9C7Bh7NS5",
    "DriverAppClientId": "298orsgitdv30h028jtr7doblp",
    "AdminCognitoIssuer": "https://cognito-idp.us-east-2.amazonaws.com/us-east-2_wKLhzyFmn",
    "AdminAppClientId": "qknlt6cqno8jchj06o88iluku",
    "AdminGroupName": "DRIVER_REVIEWERS",
    "DriverDocumentsBucketName": "godeluxe048f98d0a48e49a39fdb719ef4f9173f0bce8-dev",
    "AppSyncApiArn": "arn:aws:appsync:us-east-1:699167785952:apis/bwznmbq45bblhaljf6leiginbi",
    "AppSyncGraphqlUrl": "https://uyqyvbrpeff5zcgixmkzakvqqy.appsync-api.us-east-1.amazonaws.com/graphql",
    # Public-shaped placeholders, not credentials; no AWS requests are made.
    "StripeSecretArn": "arn:aws:secretsmanager:us-east-1:699167785952:secret:offline-placeholder-ABCDEF",
    "StripeConnectWebhookSecretArn": "arn:aws:secretsmanager:us-east-1:699167785952:secret:offline-placeholder-ABCDEF",
    "StripeOnboardingReturnOrigins": "https://jx27evwp34.execute-api.us-east-1.amazonaws.com",
    "FinancialLedgerCutoverAt": "2026-09-04T18:55:01.943Z",
    "OrderTableStreamArn": "arn:aws:dynamodb:us-east-1:699167785952:table/Order-bwznmbq45bblhaljf6leiginbi-NONE/stream/2026-07-15T07:33:09.336",
    "LegacyWalletCutoverConfirmed": "true",
})
for name in parameters:
    if name.endswith("TableName"):
        parameters[name] = name.removesuffix("TableName") + "-bwznmbq45bblhaljf6leiginbi-NONE"


def expand(template):
    # No SDK client or network call; SAM uses the Session only for region metadata.
    translator = Translator({}, Parser(), boto_session=boto3.Session(region_name="us-east-1"))
    return translator.translate(copy.deepcopy(template), copy.deepcopy(parameters))


old = expand(before)
new = expand(after)
old_role = old["Resources"]["DriverApiFunctionRole"]["Properties"]
new_role = new["Resources"]["DriverApiFunctionRole"]["Properties"]
assert old_role["AssumeRolePolicyDocument"] == new_role["AssumeRolePolicyDocument"]
assert not new_role.get("Policies"), "No inline policies may remain in the generated API role"
assert "RoleName" not in new_role
assert new["Resources"]["DriverApiFunction"]["Properties"]["Role"] == old["Resources"]["DriverApiFunction"]["Properties"]["Role"]
expected_added = {"DriverApiCoreDataPolicy", "DriverApiOperationalDataPolicy", "DriverApiSupportPolicy"}
added = set(new["Resources"]) - set(old["Resources"])
removed = set(old["Resources"]) - set(new["Resources"])
assert added == expected_added, added
assert not removed, removed
changed = [key for key in old["Resources"] if old["Resources"][key] != new["Resources"][key]]
assert changed == ["DriverApiFunctionRole"], changed
for name in expected_added:
    assert {"Ref": name} in new_role["ManagedPolicyArns"]


def resolve(value):
    if isinstance(value, list):
        return [item for node in value if (item := resolve(node)) is not None]
    if not isinstance(value, dict):
        return value
    if "Ref" in value:
        name = value["Ref"]
        if name == "AWS::NoValue":
            return None
        if name == "AWS::AccountId":
            return "699167785952"
        if name == "AWS::Partition":
            return "aws"
        if name == "AWS::Region":
            return "us-east-1"
        if name in parameters:
            return parameters[name]
        if after["Resources"].get(name, {}).get("Type") == "AWS::DynamoDB::Table":
            return f"godeluxe-driver-sandbox-{name}-ABCDEFGHIJKLM"
        raise AssertionError(f"Unknown policy reference: {name}")
    if "Fn::If" in value:
        name, yes, no = value["Fn::If"]
        assert name == "StripeConnectEnabled"
        return resolve(yes if parameters["EnableStripeConnect"] == "true" else no)
    if "Fn::GetAtt" in value:
        attribute = value["Fn::GetAtt"]
        name, field = attribute if isinstance(attribute, list) else attribute.split(".", 1)
        assert field == "Arn"
        return "arn:aws:dynamodb:us-east-1:699167785952:table/" + resolve({"Ref": name})
    if "Fn::Sub" in value:
        sub = value["Fn::Sub"]
        text, variables = sub if isinstance(sub, list) else (sub, {})
        return re.sub(r"\$\{([^}]+)\}", lambda match: str(resolve(variables.get(match[1], {"Ref": match[1]}))), text)
    return {key: resolve(node) for key, node in value.items()}


def pairs(documents):
    output = set()
    for document in documents:
        if document is None:
            continue
        for statement in document["Statement"]:
            assert statement["Effect"] == "Allow" and not statement.get("Condition")
            actions = statement["Action"]
            resources = statement["Resource"]
            for action in actions if isinstance(actions, list) else [actions]:
                for resource in resources if isinstance(resources, list) else [resources]:
                    output.add((action, resource))
    return output


old_documents = []
for policy in old_role["Policies"]:
    resolved = resolve(policy)
    if resolved:
        old_documents.append(resolved["PolicyDocument"])
new_documents = [resolve(new["Resources"][name]["Properties"]["PolicyDocument"]) for name in expected_added]
assert pairs(old_documents) == pairs(new_documents), "Transformed IAM permissions changed"
old_characters = sum(len(json.dumps(document, separators=(",", ":"))) for document in old_documents)
sizes = {name: len(json.dumps(resolve(new["Resources"][name]["Properties"]["PolicyDocument"]), separators=(",", ":"))) for name in expected_added}
assert all(size <= 6144 for size in sizes.values())

report = {
    "mode": "offline SAM translation, compared to the administrative template that failed",
    "added": sorted(added), "removed": sorted(removed), "changed": changed,
    "driverApiRoleLogicalId": "DriverApiFunctionRole",
    "driverApiRoleInlinePolicies": len(new_role.get("Policies", [])),
    "driverApiRoleManagedPolicyCount": len(new_role["ManagedPolicyArns"]),
    "driverApiTrustPolicyPreserved": True,
    "driverApiRoleReferencePreserved": True,
    "codeAndAllDataResourcesPreserved": True,
    "transformedPermissionPairsEqual": True,
    "beforeInlineCharactersRepresentative": old_characters,
    "managedPolicyCharactersRepresentative": sizes,
}
report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
print(json.dumps(report, indent=2))
