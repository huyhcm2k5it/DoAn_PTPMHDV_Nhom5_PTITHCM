package com.umccare

import com.umccare.feature.profile.formatBirthDateForDisplay
import com.umccare.feature.profile.normalizeBirthDateToIso
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ProfileDateFormatTest {
    @Test
    fun formatBirthDateForDisplayConvertsIsoToVietnameseFormat() {
        assertEquals("12/03/2010", formatBirthDateForDisplay("2010-03-12"))
        assertEquals("12/03/2010", formatBirthDateForDisplay("12/03/2010"))
        assertEquals("", formatBirthDateForDisplay("   "))
    }

    @Test
    fun normalizeBirthDateToIsoAcceptsValidDatesAndRejectsInvalidCalendarDates() {
        assertEquals("2010-03-12", normalizeBirthDateToIso("12/03/2010"))
        assertEquals("1988-06-14", normalizeBirthDateToIso("1988-06-14"))
        assertNull(normalizeBirthDateToIso("32/13/2020"))
        assertNull(normalizeBirthDateToIso("29/02/2023"))
        assertNull(normalizeBirthDateToIso(""))
    }
}
