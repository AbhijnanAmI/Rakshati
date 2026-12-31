package app.rakshati;

import android.Manifest;
import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

/** Hands over text shared from other apps, and asks for the notification permission. */
@CapacitorPlugin(
    name = "Phone",
    permissions = @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
)
public class PhonePlugin extends Plugin {

    private String sharedText = "";

    @Override
    public void load() {
        read(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (read(intent)) notifyListeners("sharedText", new JSObject());
    }

    @PluginMethod
    public synchronized void takeSharedText(PluginCall call) {
        JSObject result = new JSObject();
        result.put("text", sharedText);
        sharedText = "";
        call.resolve(result);
    }

    private synchronized boolean read(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return false;
        // Reopening from the recent apps list replays the old intent.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null || text.isEmpty()) return false;
        sharedText = text.substring(0, Math.min(text.length(), 2000));
        return true;
    }
}
