#import <AppKit/AppKit.h>
#import <UserNotifications/UserNotifications.h>
#import <Security/Security.h>
#import <objc/runtime.h>
#include <stdatomic.h>

typedef void (*OrbitPushCallback)(int, const unsigned char *, size_t);
static OrbitPushCallback callback;
static BOOL installed;
static atomic_bool active;
static BOOL notificationLaunch;
static void (*originalDidFinishLaunching)(id, SEL, NSNotification *);

static void did_finish_launching(id delegate, SEL selector, NSNotification *notification) {
    notificationLaunch = notification.userInfo[NSApplicationLaunchUserNotificationKey] != nil;
    originalDidFinishLaunching(delegate, selector, notification);
}

static BOOL prepare_launch(id delegate) {
    Class delegateClass = object_getClass(delegate);
    SEL selector = @selector(applicationDidFinishLaunching:);
    Method method = class_getInstanceMethod(delegateClass, selector);
    if (!method) return NO;
    originalDidFinishLaunching = (void (*)(id, SEL, NSNotification *))method_getImplementation(method);
    if (!class_addMethod(delegateClass, selector, (IMP)did_finish_launching, method_getTypeEncoding(method))) {
        method_setImplementation(method, (IMP)did_finish_launching);
    }
    return YES;
}

BOOL orbit_push_prepare_launch(void) {
    return prepare_launch(NSApp.delegate);
}

BOOL orbit_push_notification_launch(void) {
    return notificationLaunch;
}

static void emit(int kind, NSString *payload) {
    NSData *bytes = [payload dataUsingEncoding:NSUTF8StringEncoding];
    callback(kind, bytes.bytes, bytes.length);
}

static BOOL configured(void) {
    if (@available(macOS 10.14, *)) {} else { return NO; }
    SecTaskRef task = SecTaskCreateFromSelf(kCFAllocatorDefault);
    if (!task) return NO;
    CFTypeRef entitlement = SecTaskCopyValueForEntitlement(task, CFSTR("com.apple.developer.aps-environment"), NULL);
    CFRelease(task);
    BOOL enabled = entitlement && CFGetTypeID(entitlement) == CFStringGetTypeID()
        && (CFEqual(entitlement, CFSTR("development")) || CFEqual(entitlement, CFSTR("production")));
    if (entitlement) CFRelease(entitlement);
    return enabled;
}

static void registered(id delegate, SEL selector, NSApplication *application, NSData *token) {
    (void)delegate; (void)selector; (void)application;
    NSMutableString *hex = [NSMutableString stringWithCapacity:token.length * 2];
    const unsigned char *bytes = token.bytes;
    for (NSUInteger index = 0; index < token.length; index++) [hex appendFormat:@"%02x", bytes[index]];
    emit(4, hex);
}

static void failed(id delegate, SEL selector, NSApplication *application, NSError *error) {
    (void)delegate; (void)selector; (void)application; (void)error;
    emit(7, @"registration");
}

API_AVAILABLE(macos(10.14))
@interface OrbitPushDelegate : NSObject <UNUserNotificationCenterDelegate>
@end

@implementation OrbitPushDelegate
- (void)userNotificationCenter:(UNUserNotificationCenter *)center willPresentNotification:(UNNotification *)notification withCompletionHandler:(void (^)(UNNotificationPresentationOptions))completionHandler {
    emit(5, @"");
    UNNotificationPresentationOptions presentation = UNNotificationPresentationOptionAlert | UNNotificationPresentationOptionSound;
    if (@available(macOS 11.0, *)) presentation = UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList | UNNotificationPresentationOptionSound;
    completionHandler(atomic_load(&active) ? presentation : UNNotificationPresentationOptionNone);
}
- (void)userNotificationCenter:(UNUserNotificationCenter *)center didReceiveNotificationResponse:(UNNotificationResponse *)response withCompletionHandler:(void (^)(void))completionHandler {
    BOOL done = [response.actionIdentifier isEqualToString:@"orbit-reminder-done"];
    if (done || [response.actionIdentifier isEqualToString:UNNotificationDefaultActionIdentifier]) {
        NSData *payload = [NSJSONSerialization dataWithJSONObject:response.notification.request.content.userInfo options:0 error:nil];
        callback(done ? 8 : 6, payload.bytes, payload.length);
    }
    completionHandler();
}
@end

API_AVAILABLE(macos(10.14)) static OrbitPushDelegate *notificationDelegate;

void orbit_push_init(OrbitPushCallback handler) {
    callback = handler;
    if (@available(macOS 10.14, *)) {
    if (!configured()) return;
    notificationDelegate = [OrbitPushDelegate new];
    UNUserNotificationCenter.currentNotificationCenter.delegate = notificationDelegate;
    Class delegateClass = object_getClass(NSApp.delegate);
    BOOL tokenAdded = class_addMethod(delegateClass, @selector(application:didRegisterForRemoteNotificationsWithDeviceToken:), (IMP)registered, "v@:@@");
    BOOL failureAdded = class_addMethod(delegateClass, @selector(application:didFailToRegisterForRemoteNotificationsWithError:), (IMP)failed, "v@:@@");
    installed = tokenAdded && failureAdded;
    }
}

void orbit_push_category(const char *title) {
    if (@available(macOS 10.14, *)) {
        UNNotificationAction *done = [UNNotificationAction actionWithIdentifier:@"orbit-reminder-done"
            title:[NSString stringWithUTF8String:title] options:UNNotificationActionOptionNone];
        UNNotificationCategory *category = [UNNotificationCategory categoryWithIdentifier:@"orbit-repeat-reminder"
            actions:@[done] intentIdentifiers:@[] options:UNNotificationCategoryOptionNone];
        [UNUserNotificationCenter.currentNotificationCenter setNotificationCategories:[NSSet setWithObject:category]];
    }
}

static void finish(UNAuthorizationStatus status, BOOL token) API_AVAILABLE(macos(10.14));
static void finish(UNAuthorizationStatus status, BOOL token) {
    if (status == UNAuthorizationStatusDenied) { emit(3, @""); return; }
    if (status == UNAuthorizationStatusNotDetermined) { emit(1, @""); return; }
    emit(2, @"");
    if (token) dispatch_async(dispatch_get_main_queue(), ^{ [NSApp registerForRemoteNotifications]; });
}

static void request_authorization(BOOL prompt, BOOL token) API_AVAILABLE(macos(10.14));
static void request_authorization(BOOL prompt, BOOL token) {
    if (!installed) { emit(7, @"internal"); return; }
    UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
    [center getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
        if (prompt && settings.authorizationStatus == UNAuthorizationStatusNotDetermined) {
            [center requestAuthorizationWithOptions:(UNAuthorizationOptionAlert | UNAuthorizationOptionSound) completionHandler:^(BOOL granted, NSError *error) {
                if (error) { emit(7, @"authorization"); return; }
                finish(granted ? UNAuthorizationStatusAuthorized : UNAuthorizationStatusDenied, token);
            }];
        } else finish(settings.authorizationStatus, token);
    }];
}

void orbit_push_request(BOOL prompt, BOOL token) {
    if (@available(macOS 10.14, *)) {
    if (!configured()) { emit(0, @"signature has no com.apple.developer.aps-environment entitlement"); return; }
    request_authorization(prompt, token);
    } else { emit(0, @"macOS is older than 10.14"); }
}

BOOL orbit_push_stop(void) {
    if (@available(macOS 10.14, *)) {
    if (!configured()) return YES;
    dispatch_sync(dispatch_get_main_queue(), ^{
        [NSApp unregisterForRemoteNotifications];
        [UNUserNotificationCenter.currentNotificationCenter removeAllDeliveredNotifications];
    });
    }
    return YES;
}

void orbit_push_set_active(BOOL enabled) {
    atomic_store(&active, enabled);
}
