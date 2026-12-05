package com.umccare

import com.umccare.feature.booking.isChargePayable
import com.umccare.feature.booking.isStripeReturnUri
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BillingPaymentRulesTest {
    @Test
    fun isChargePayableAllowsOnlyOpenUnsettledCharges() {
        assertTrue(isChargePayable("OPEN", "UNSETTLED", null))
        assertTrue(isChargePayable("OPEN", null, "FAILED"))

        assertFalse(isChargePayable("PAID", "SETTLED", "SUCCEEDED"))
        assertFalse(isChargePayable("VOID", "UNSETTLED", null))
        assertFalse(isChargePayable("OPEN", "REQUESTED", null))
        assertFalse(isChargePayable("OPEN", "RESERVED", null))
        assertFalse(isChargePayable("OPEN", "IN_DOUBT", null))
        assertFalse(isChargePayable("OPEN", "UNSETTLED", "PENDING"))
        assertFalse(isChargePayable("OPEN", "UNSETTLED", "IN_DOUBT"))
        assertFalse(isChargePayable("OPEN", "UNSETTLED", "SUCCEEDED"))
    }

    @Test
    fun isStripeReturnUriMatchesOnlyAppReturnPaths() {
        assertTrue(isStripeReturnUri("/api/v1/payments/stripe/return", "success", "cs_123"))
        assertTrue(isStripeReturnUri("/billing/return", "cancel", null))

        assertFalse(isStripeReturnUri("/3ds/challenge", "success", null))
        assertFalse(isStripeReturnUri("/c/pay/cs_test_123", null, "cs_test_123"))
        assertFalse(isStripeReturnUri(null, "cancel", null))
    }
}
