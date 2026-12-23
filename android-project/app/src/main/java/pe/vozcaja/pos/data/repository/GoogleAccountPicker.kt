package pe.vozcaja.pos.data.repository

import android.content.Context
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import pe.vozcaja.pos.BuildConfig

data class GoogleAccountResult(
    val idToken: String,
    val email: String,
    val displayName: String?
)

class GoogleAccountPicker(private val context: Context) {
    private val credentialManager = CredentialManager.create(context)

    suspend fun pickAccount(): Result<GoogleAccountResult> {
        return try {
            val googleIdOption = GetGoogleIdOption.Builder()
                .setServerClientId(BuildConfig.GOOGLE_WEB_CLIENT_ID)
                .setFilterByAuthorizedAccounts(false)
                .setAutoSelectEnabled(false)
                .build()

            val request = GetCredentialRequest.Builder()
                .addCredentialOption(googleIdOption)
                .build()

            val response = credentialManager.getCredential(
                request = request,
                context = context
            )

            val credential = response.credential
            if (credential is CustomCredential &&
                credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
            ) {
                val googleCred = GoogleIdTokenCredential.createFrom(credential.data)
                Result.success(
                    GoogleAccountResult(
                        idToken = googleCred.idToken,
                        email = googleCred.id,
                        displayName = googleCred.displayName
                    )
                )
            } else {
                Result.failure(IllegalStateException("Credencial de Google no reconocida."))
            }
        } catch (cancel: GetCredentialCancellationException) {
            Result.failure(IllegalStateException("Selección de cuenta cancelada."))
        } catch (e: Exception) {
            Result.failure(
                IllegalStateException(
                    "Google Sign-In requiere SHA-1 y google-services.json real en Firebase. Usa Correo + PIN debajo para entrar al instante."
                )
            )
        }
    }
}
