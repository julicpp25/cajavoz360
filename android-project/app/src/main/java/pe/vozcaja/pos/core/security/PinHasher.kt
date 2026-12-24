package pe.vozcaja.pos.core.security

import java.security.MessageDigest
import java.security.SecureRandom
import java.text.Normalizer
import java.util.Locale
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * Genera y verifica hashes PBKDF2WithHmacSHA256 con sal aleatoria de 16 bytes.
 * Formato persistido en Firestore:
 *   pbkdf2$<iteraciones>$<saltHex32chars>$<hashHex64chars>
 *
 * Nunca guardes ni loguees el PIN en texto plano.
 */
object PinHasher {
    private const val ALGORITHM = "PBKDF2WithHmacSHA256"
    private const val ITERATIONS = 100_000
    private const val KEY_LENGTH_BITS = 256
    private const val SALT_BYTES = 16
    private val PIN_REGEX = Regex("^\\d{4,6}$")

    fun isValidPinFormat(pin: String): Boolean = PIN_REGEX.matches(pin.trim())

    fun hashPin(pin: String): String {
        val clean = pin.trim()
        require(isValidPinFormat(clean)) { "El PIN debe contener entre 4 y 6 dígitos." }

        val salt = ByteArray(SALT_BYTES)
        SecureRandom().nextBytes(salt)
        val hash = derive(clean.toCharArray(), salt, ITERATIONS)
        return "pbkdf2\$$ITERATIONS\$${salt.toHex()}\$${hash.toHex()}"
    }

    fun verifyPin(pin: String, storedHash: String): Boolean {
        val parts = storedHash.split("$")
        if (parts.size != 4 || parts[0] != "pbkdf2") return false
        val iterations = parts[1].toIntOrNull() ?: return false
        val salt = parts[2].hexToBytesOrNull() ?: return false
        val expected = parts[3].hexToBytesOrNull() ?: return false

        val computed = derive(pin.trim().toCharArray(), salt, iterations)
        // Comparación en tiempo constante contra timing attacks
        return MessageDigest.isEqual(computed, expected)
    }

    /**
     * Deriva una clave fuerte (>= 32 chars) para Firebase Auth (Correo + Contraseña)
     * a partir de un PIN de 4-6 dígitos sin guardar jamás el PIN en texto plano.
     */
    fun deriveAuthPassword(email: String, pin: String): String {
        val input = "vozcaja-auth-v1:${email.trim().lowercase(Locale.US)}:${pin.trim()}"
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return digest.toHex()
    }

    /**
     * Normaliza el nombre del colaborador para búsquedas sin distinguir tildes ni mayúsculas.
     */
    fun normalizeStaffName(name: String): String {
        val nfd = Normalizer.normalize(name.trim(), Normalizer.Form.NFD)
        return nfd
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
            .replace(Regex("\\s+"), " ")
            .trim()
            .lowercase(Locale.US)
    }

    /**
     * Genera el ID SHA-256 (64 caracteres hex) del índice staffLookup/{lookupId}
     * sin exponer nombres ni códigos de tienda en la ruta pública.
     */
    fun staffLookupId(storeCode: String, employeeName: String): String {
        val key = "${storeCode.trim().uppercase(Locale.US)}:${normalizeStaffName(employeeName)}"
        val digest = MessageDigest.getInstance("SHA-256").digest(key.toByteArray(Charsets.UTF_8))
        return digest.toHex()
    }

    private fun derive(chars: CharArray, salt: ByteArray, iterations: Int): ByteArray {
        val spec = PBEKeySpec(chars, salt, iterations, KEY_LENGTH_BITS)
        return try {
            SecretKeyFactory.getInstance(ALGORITHM).generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
    }

    private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }

    private fun String.hexToBytesOrNull(): ByteArray? {
        if (length % 2 != 0) return null
        return runCatching {
            ByteArray(length / 2) { i -> substring(i * 2, i * 2 + 2).toInt(16).toByte() }
        }.getOrNull()
    }
}
