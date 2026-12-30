/** The same switch as Settings, App info, Notifications. Run as root: app_process / Switch <package> <uid> <true|false> */
public class Switch {
  public static void main(String[] a) throws Exception {
    Object b = Class.forName("android.os.ServiceManager").getMethod("getService", String.class).invoke(null, "notification");
    Object n = Class.forName("android.app.INotificationManager$Stub").getMethod("asInterface", Class.forName("android.os.IBinder")).invoke(null, b);
    Class.forName("android.app.INotificationManager").getMethod("setNotificationsEnabledForPackage", String.class, int.class, boolean.class).invoke(n, a[0], Integer.parseInt(a[1]), Boolean.parseBoolean(a[2]));
    System.out.println("switched " + a[2]);
  }
}
