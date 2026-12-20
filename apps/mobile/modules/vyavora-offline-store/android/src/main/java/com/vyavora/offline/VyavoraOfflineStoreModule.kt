package com.vyavora.offline

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.CopyOnWriteArrayList

data class OfflineCommandRecord(
    val commandId: String,
    val idempotencyKey: String,
    val deviceSequence: Long,
    val businessId: String,
    val commandType: String,
    val payloadJson: String,
    val status: String = "PENDING",
    val createdAtIso: String
)

/**
 * Expo native Kotlin module backing Vyavora's offline command queue.
 * Phase 1 stores queued items with status=PENDING and never claims false completion;
 * encrypted Room/SQLite + WorkManager sync wires in later phases.
 */
class VyavoraOfflineStoreModule : Module() {
    private val queue = CopyOnWriteArrayList<OfflineCommandRecord>()

    override fun definition() = ModuleDefinition {
        Name("VyavoraOfflineStore")

        Function("isNativeBacked") {
            true
        }

        Function("enqueue") { recordMap: Map<String, Any?> ->
            val commandId = recordMap["commandId"] as? String
                ?: throw IllegalArgumentException("commandId is required")
            val idempotencyKey = recordMap["idempotencyKey"] as? String
                ?: throw IllegalArgumentException("idempotencyKey is required")
            val deviceSequence = (recordMap["deviceSequence"] as? Number)?.toLong()
                ?: throw IllegalArgumentException("deviceSequence is required")
            val businessId = recordMap["businessId"] as? String
                ?: throw IllegalArgumentException("businessId is required")
            val commandType = recordMap["commandType"] as? String
                ?: throw IllegalArgumentException("commandType is required")
            val payloadJson = recordMap["payloadJson"] as? String
                ?: throw IllegalArgumentException("payloadJson is required")
            val createdAtIso = recordMap["createdAtIso"] as? String
                ?: throw IllegalArgumentException("createdAtIso is required")

            val record = OfflineCommandRecord(
                commandId = commandId,
                idempotencyKey = idempotencyKey,
                deviceSequence = deviceSequence,
                businessId = businessId,
                commandType = commandType,
                payloadJson = payloadJson,
                status = "PENDING",
                createdAtIso = createdAtIso
            )
            queue.add(record)

            mapOf(
                "commandId" to record.commandId,
                "idempotencyKey" to record.idempotencyKey,
                "deviceSequence" to record.deviceSequence,
                "businessId" to record.businessId,
                "commandType" to record.commandType,
                "payloadJson" to record.payloadJson,
                "status" to record.status,
                "createdAtIso" to record.createdAtIso
            )
        }

        Function("listPending") {
            queue.filter { it.status == "PENDING" }.map { record ->
                mapOf(
                    "commandId" to record.commandId,
                    "idempotencyKey" to record.idempotencyKey,
                    "deviceSequence" to record.deviceSequence,
                    "businessId" to record.businessId,
                    "commandType" to record.commandType,
                    "payloadJson" to record.payloadJson,
                    "status" to record.status,
                    "createdAtIso" to record.createdAtIso
                )
            }
        }
    }
}
