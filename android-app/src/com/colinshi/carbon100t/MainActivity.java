package com.colinshi.carbon100t;
import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.webkit.*;
import android.Manifest;
import android.content.pm.PackageManager;
public class MainActivity extends Activity {
  private WebView web; private ValueCallback<Uri[]> fileCb;
  private static final int FILE_REQ=1001;
  protected void onCreate(Bundle b){ super.onCreate(b);
    if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
      requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},1);
    web=new WebView(this); setContentView(web);
    WebSettings s=web.getSettings();
    s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setDatabaseEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false); s.setAllowFileAccess(true);
    s.setUserAgentString(s.getUserAgentString()+" Carbon100TApp/1.0");
    web.setWebViewClient(new WebViewClient());
    web.setWebChromeClient(new WebChromeClient(){
      public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams p){
        if(fileCb!=null) fileCb.onReceiveValue(null); fileCb=cb;
        Intent i=p.createIntent(); i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
        try{ startActivityForResult(i,FILE_REQ);}catch(Exception e){ fileCb=null; return false;}
        return true;
      }
      public void onPermissionRequest(PermissionRequest r){ r.grant(r.getResources()); }
    });
    CookieManager.getInstance().setAcceptCookie(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(web,true);
    if(b!=null) web.restoreState(b);
    else web.loadUrl("https://carbon-based-100t-cabx2.sprites.app/operator-app/");
  }
  protected void onActivityResult(int req,int res,Intent data){ super.onActivityResult(req,res,data);
    if(req==FILE_REQ && fileCb!=null){
      Uri[] result=null;
      if(res==RESULT_OK && data!=null){
        if(data.getClipData()!=null){ int n=data.getClipData().getItemCount(); result=new Uri[n];
          for(int i=0;i<n;i++) result[i]=data.getClipData().getItemAt(i).getUri();
        } else if(data.getData()!=null) result=new Uri[]{data.getData()};
      }
      fileCb.onReceiveValue(result); fileCb=null;
    }
  }
  protected void onSaveInstanceState(Bundle b){ super.onSaveInstanceState(b); web.saveState(b); }
  public void onBackPressed(){ if(web.canGoBack()) web.goBack(); else super.onBackPressed(); }
  protected void onPause(){ super.onPause(); web.onPause(); }
  protected void onResume(){ super.onResume(); web.onResume(); }
}
