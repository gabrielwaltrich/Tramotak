package io.github.gabrielwaltrich.tramotak.auth

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Issue 011: o manifesto não permite texto claro nem backup do banco/login. (Lê o arquivo-fonte; o merge com o AppAuth fica para o login.) */
class ManifestTest {
    private val app = File("src/main/AndroidManifest.xml").readText()

    @Test fun semTrafegoEmTextoClaroENemBackup() {
        assertTrue(app.contains("""android:networkSecurityConfig="@xml/network_security_config""""))
        assertTrue(app.contains("""android:usesCleartextTraffic="false""""))
        assertTrue(app.contains("""android:allowBackup="false""""))
        assertTrue(File("src/main/res/xml/network_security_config.xml").readText().contains("""cleartextTrafficPermitted="false""""))
    }

    @Test fun regrasDeExtracaoExcluemBancoEPreferencias() {
        assertTrue(app.contains("""android:dataExtractionRules="@xml/data_extraction_rules""""))
        val rules = File("src/main/res/xml/data_extraction_rules.xml").readText()
        for (domain in listOf("database", "sharedpref")) assertTrue(domain, rules.contains("""domain="$domain""""))
        assertFalse(rules.contains("<include"))
        assertTrue(rules.contains("<device-transfer>") && rules.contains("<cloud-backup>"))
    }

    @Test fun soOLauncherEOWidgetSaoExportados() {
        assertTrue(Regex("""android:exported="true"""").findAll(app).count() == 2)
        assertTrue(app.contains("""android:name=".widget.TramotakWidgetProvider""""))
    }
}
