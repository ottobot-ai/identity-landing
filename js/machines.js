// Machine definitions copied from the ottochain repository (origin/main 48e7893).
//   factory, shop  RiverdaleEconomyStateMachineSuite.scala (tax, sale and closing events left out)
//   title          RealEstateStateMachineSuite.scala
//   payment        e2e-test/examples/adjudicated-htlc/definition.json
//   agent          e2e-test/examples/agent-mandate/definition.json
// Do not edit the rules here to suit the demo: the page tells visitors they are the real ones.
window.OTTO_MACHINES = {
  factory: {
    initialState: "idle",
    states: {"idle": {"id": "idle", "isFinal": false}, "production_scheduled": {"id": "production_scheduled", "isFinal": false}, "producing": {"id": "producing", "isFinal": false}, "inventory_full": {"id": "inventory_full", "isFinal": false}, "shipping": {"id": "shipping", "isFinal": false}, "supply_shortage": {"id": "supply_shortage", "isFinal": false}},
    transitions: [
      {"from": "idle", "to": "production_scheduled", "eventName": "schedule_production", "guard": {"and": [{">=": [{"var": "state.rawMaterials"}, {"var": "state.requiredMaterials"}]}, {"<": [{"var": "state.inventory"}, {"var": "state.maxInventory"}]}]}, "effect": [["status", "production_scheduled"], ["scheduledAt", {"var": "event.timestamp"}], ["batchSize", {"var": "event.batchSize"}]], "dependencies": []},
      {"from": "production_scheduled", "to": "producing", "eventName": "start_production", "guard": true, "effect": [["status", "producing"], ["productionStartedAt", {"var": "event.timestamp"}], ["rawMaterials", {"-": [{"var": "state.rawMaterials"}, {"var": "state.requiredMaterials"}]}]], "dependencies": []},
      {"from": "producing", "to": "inventory_full", "eventName": "complete_batch", "guard": {">=": [{"+": [{"var": "state.inventory"}, {"var": "state.batchSize"}]}, {"var": "state.maxInventory"}]}, "effect": [["status", "inventory_full"], ["inventory", {"+": [{"var": "state.inventory"}, {"var": "state.batchSize"}]}], ["completedAt", {"var": "event.timestamp"}], ["totalProduced", {"+": [{"var": "state.totalProduced"}, {"var": "state.batchSize"}]}]], "dependencies": []},
      {"from": "inventory_full", "to": "shipping", "eventName": "fulfill_order", "guard": {">=": [{"var": "state.inventory"}, {"var": "event.orderQuantity"}]}, "effect": {"_triggers": [{"targetMachineId": {"var": "event.retailerId"}, "eventName": "receive_shipment", "payload": {"quantity": {"var": "event.orderQuantity"}, "supplier": {"var": "machineId"}, "shipmentId": {"var": "event.shipmentId"}}}], "status": "shipping", "inventory": {"-": [{"var": "state.inventory"}, {"var": "event.orderQuantity"}]}, "shipmentCount": {"+": [{"var": "state.shipmentCount"}, 1]}}, "dependencies": []},
      {"from": "shipping", "to": "idle", "eventName": "complete_shipment", "guard": true, "effect": [["status", "idle"], ["lastShipmentCompletedAt", {"var": "event.timestamp"}]], "dependencies": []},
      {"from": "shipping", "to": "production_scheduled", "eventName": "schedule_production", "guard": {"and": [{">=": [{"var": "state.rawMaterials"}, {"var": "state.requiredMaterials"}]}, {"<": [{"var": "state.inventory"}, {"var": "state.maxInventory"}]}]}, "effect": [["status", "production_scheduled"], ["scheduledAt", {"var": "event.timestamp"}], ["batchSize", {"var": "event.batchSize"}]], "dependencies": []},
      {"from": "idle", "to": "supply_shortage", "eventName": "check_materials", "guard": {"<": [{"var": "state.rawMaterials"}, {"var": "state.requiredMaterials"}]}, "effect": {"_emit": [{"name": "alert", "data": {"severity": "high", "message": "Raw material shortage detected", "manufacturer": {"var": "machineId"}}}], "status": "supply_shortage", "shortageDetectedAt": {"var": "event.timestamp"}}, "dependencies": []},
    ]
  },
  shop: {
    initialState: "open",
    states: {"open": {"id": "open", "isFinal": false}, "stocking": {"id": "stocking", "isFinal": false}, "sale_active": {"id": "sale_active", "isFinal": false}, "inventory_low": {"id": "inventory_low", "isFinal": false}, "closed": {"id": "closed", "isFinal": false}, "holiday_hours": {"id": "holiday_hours", "isFinal": false}},
    transitions: [
      {"from": "open", "to": "inventory_low", "eventName": "check_inventory", "guard": {"<": [{"var": "state.stock"}, {"var": "state.reorderThreshold"}]}, "effect": {"_triggers": [{"targetMachineId": "factory", "eventName": "fulfill_order", "payload": {"retailerId": {"var": "machineId"}, "orderQuantity": {"var": "state.reorderQuantity"}, "shipmentId": {"var": "event.shipmentId"}}}], "status": "inventory_low", "reorderInitiatedAt": {"var": "event.timestamp"}}, "dependencies": []},
      {"from": "inventory_low", "to": "stocking", "eventName": "receive_shipment", "guard": {"===": [{"var": "event.supplier"}, "factory"]}, "effect": [["status", "stocking"], ["stock", {"+": [{"var": "state.stock"}, {"var": "event.quantity"}]}], ["lastRestockAt", {"var": "event.timestamp"}]], "dependencies": []},
      {"from": "stocking", "to": "open", "eventName": "reopen", "guard": true, "effect": [["status", "open"], ["reopenedAt", {"var": "event.timestamp"}]], "dependencies": []},
    ]
  },
  title: {
    initialState: "PENDING",
    states: {"PENDING": {"id": "PENDING", "isFinal": false}, "searching": {"id": "searching", "isFinal": false}, "clear": {"id": "clear", "isFinal": false}, "issues_found": {"id": "issues_found", "isFinal": false}, "insured": {"id": "insured", "isFinal": false}, "transferred": {"id": "transferred", "isFinal": true}},
    transitions: [
      {"from": "PENDING", "to": "searching", "eventName": "search", "guard": true, "effect": [["status", "searching"], ["searchStartedAt", {"var": "event.timestamp"}]], "dependencies": []},
      {"from": "searching", "to": "clear", "eventName": "complete_search", "guard": {"===": [{"var": "event.issuesFound"}, 0]}, "effect": [["status", "clear"], ["clearAt", {"var": "event.timestamp"}]], "dependencies": []},
      {"from": "searching", "to": "issues_found", "eventName": "complete_search", "guard": {">": [{"var": "event.issuesFound"}, 0]}, "effect": [["status", "issues_found"], ["issues", {"var": "event.issuesFound"}], ["foundAt", {"var": "event.timestamp"}]], "dependencies": []},
      {"from": "issues_found", "to": "clear", "eventName": "resolve_issues", "guard": true, "effect": [["status", "clear"], ["resolvedAt", {"var": "event.timestamp"}]], "dependencies": []},
      {"from": "clear", "to": "insured", "eventName": "insure", "guard": true, "effect": [["status", "insured"], ["insuredAt", {"var": "event.timestamp"}]], "dependencies": []},
      {"from": "insured", "to": "transferred", "eventName": "transfer", "guard": true, "effect": [["status", "transferred"], ["transferredAt", {"var": "event.timestamp"}], ["fromOwner", {"var": "event.fromOwner"}], ["toOwner", {"var": "event.toOwner"}]], "dependencies": []},
    ]
  },
  payment: {
    initialState: "LOCKED",
    states: {"LOCKED": {"id": "LOCKED", "isFinal": false, "metadata": null}, "DISPUTED": {"id": "DISPUTED", "isFinal": false, "metadata": null}, "CLAIMED": {"id": "CLAIMED", "isFinal": true, "metadata": null}, "REFUNDED": {"id": "REFUNDED", "isFinal": true, "metadata": null}},
    transitions: [
      {"from": "LOCKED", "to": "CLAIMED", "eventName": "claim", "guard": {"and": [{"===": [{"poseidon": [[{"var": "event.secret"}]]}, {"var": "state.hashLock"}]}, {"<=": [{"var": "$ordinal"}, {"var": "state.timeoutOrdinal"}]}]}, "effect": {"merge": [{"var": "state"}, {"status": "claimed", "preimage": {"var": "event.secret"}, "claimedAt": {"var": "$ordinal"}}]}, "dependencies": []},
      {"from": "LOCKED", "to": "REFUNDED", "eventName": "refund", "guard": {">": [{"var": "$ordinal"}, {"var": "state.timeoutOrdinal"}]}, "effect": {"merge": [{"var": "state"}, {"status": "refunded", "refundedAt": {"var": "$ordinal"}}]}, "dependencies": []},
      {"from": "LOCKED", "to": "DISPUTED", "eventName": "dispute", "guard": {"!!": [{"var": "event.reason"}]}, "effect": {"merge": [{"var": "state"}, {"status": "disputed", "disputeReason": {"var": "event.reason"}, "disputedAt": {"var": "$ordinal"}}]}, "dependencies": []},
      {"from": "DISPUTED", "to": "CLAIMED", "eventName": "adjudicate_release", "guard": {"schnorr_verify": [{"var": "state.adjudicatorPubKey"}, "0x72656c656173653a48544c432d41444a2d303031", {"var": "event.ruling"}]}, "effect": {"merge": [{"var": "state"}, {"status": "adjudicated_release", "resolution": "release", "resolvedAt": {"var": "$ordinal"}}]}, "dependencies": []},
      {"from": "DISPUTED", "to": "REFUNDED", "eventName": "adjudicate_refund", "guard": {"schnorr_verify": [{"var": "state.adjudicatorPubKey"}, "0x726566756e643a48544c432d41444a2d303031", {"var": "event.ruling"}]}, "effect": {"merge": [{"var": "state"}, {"status": "adjudicated_refund", "resolution": "refund", "resolvedAt": {"var": "$ordinal"}}]}, "dependencies": []},
    ]
  },
  agent: {
    initialState: "active",
    states: {"active": {"id": "active", "isFinal": false}, "revoked": {"id": "revoked", "isFinal": false}},
    transitions: [
      {"from": "active", "to": "active", "eventName": "authorize", "guard": {"and": [{"in": [{"var": "state.agent"}, {"map": [{"var": "proofs"}, {"var": "address"}]}]}, {"===": [{"typeof": [{"var": "event.amountCents"}]}, "int"]}, {">": [{"var": "event.amountCents"}, 0]}, {"<=": [{"var": "event.amountCents"}, {"var": "state.remainingCents"}]}, {"in": [{"var": "event.payee"}, {"var": "state.suppliers"}]}, {"<": [{"var": "$ordinal"}, {"var": "state.expiresAt"}]}, {"===": [{"var": "event.requestNumber"}, {"+": [{"var": "state.lastRequestNumber"}, 1]}]}, {"or": [{"<=": [{"var": "event.amountCents"}, {"var": "state.soloLimitCents"}]}, {"and": [{"!==": [{"var": "state.agent"}, {"var": "state.cosigner"}]}, {"in": [{"var": "state.cosigner"}, {"map": [{"var": "proofs"}, {"var": "address"}]}]}]}]}]}, "effect": {"remainingCents": {"-": [{"var": "state.remainingCents"}, {"var": "event.amountCents"}]}, "lastRequestNumber": {"var": "event.requestNumber"}, "lastAuthorization": {"amountCents": {"var": "event.amountCents"}, "payee": {"var": "event.payee"}, "requestNumber": {"var": "event.requestNumber"}, "signers": {"map": [{"var": "proofs"}, {"var": "address"}]}, "ordinal": {"var": "$ordinal"}}}, "dependencies": []},
      {"from": "active", "to": "revoked", "eventName": "revoke", "guard": {"in": [{"var": "state.owner"}, {"map": [{"var": "proofs"}, {"var": "address"}]}]}, "effect": {"revokedAt": {"var": "$ordinal"}}, "dependencies": []},
      {"from": "revoked", "to": "revoked", "eventName": "authorize", "guard": false, "effect": {}, "dependencies": []},
    ]
  },
};
