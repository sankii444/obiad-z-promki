package pl.obiadzpromki.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // tło aplikacji od pierwszej klatki, także w trybie ciemnym (bez białego błysku przed wczytaniem strony)
        if (getBridge() != null) getBridge().getWebView().setBackgroundColor(ContextCompat.getColor(this, R.color.tlo));
    }
}
