package com.umccare.feature.booking

private val NON_PAYABLE_SETTLEMENT_STATES = setOf("REQUESTED", "RESERVED", "IN_DOUBT", "SETTLED", "SUCCEEDED")
private val NON_PAYABLE_PAYMENT_STATES = setOf("PENDING", "IN_DOUBT", "SUCCEEDED")

fun isChargePayable(
    chargeState: String,
    settlementState: String? = null,
    latestPaymentState: String? = null
): Boolean {
    if (!chargeState.equals("OPEN", ignoreCase = true)) return false
    if (settlementState != null && settlementState.uppercase() in NON_PAYABLE_SETTLEMENT_STATES) {
        return false
    }
    if (latestPaymentState != null && latestPaymentState.uppercase() in NON_PAYABLE_PAYMENT_STATES) {
        return false
    }
    return true
}

fun isStripeReturnUri(
    uriPath: String?,
    statusParam: String? = null,
    sessionParam: String? = null
): Boolean {
    val normalizedPath = uriPath.orEmpty().lowercase()
    return normalizedPath.contains("/stripe/return") ||
        normalizedPath.contains("/billing/return")
}
