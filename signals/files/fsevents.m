// One FSEvents stream per watched folder, all on the main queue of one process.
// The caller commits each whole callback together with its cursor.
#import <Foundation/Foundation.h>
#import <CoreServices/CoreServices.h>
#include <sys/stat.h>

typedef void (*Receive)(int folder, uint64_t cursor, const char *json, FSEventStreamEventFlags signals);
typedef struct {
    Receive receive;
    int folder;
} Target;

static const FSEventStreamEventFlags Changes =
    kFSEventStreamEventFlagItemCreated | kFSEventStreamEventFlagItemRemoved |
    kFSEventStreamEventFlagItemModified | kFSEventStreamEventFlagItemRenamed;
static const FSEventStreamEventFlags Kinds =
    kFSEventStreamEventFlagItemIsFile | kFSEventStreamEventFlagItemIsDir;
static const FSEventStreamEventFlags Lost =
    kFSEventStreamEventFlagMustScanSubDirs | kFSEventStreamEventFlagUserDropped |
    kFSEventStreamEventFlagKernelDropped | kFSEventStreamEventFlagEventIdsWrapped |
    kFSEventStreamEventFlagRootChanged;

uint64_t files_current_id(void) { return FSEventsGetCurrentEventId(); }

int files_journal(const char *root, unsigned char uuid[16]) {
    struct stat s;
    if (stat(root, &s)) return 0;
    CFUUIDRef id = FSEventsCopyUUIDForDevice(s.st_dev);
    if (!id) return 0;
    CFUUIDBytes bytes = CFUUIDGetUUIDBytes(id);
    memcpy(uuid, &bytes, 16);
    CFRelease(id);
    return 1;
}

static void record(ConstFSEventStreamRef stream, void *info, size_t count, void *paths,
                   const FSEventStreamEventFlags flags[], const FSEventStreamEventId ids[]) {
    @autoreleasepool {
        Target *target = info;
        NSArray *items = (__bridge NSArray *)paths;
        NSMutableArray *changes = [NSMutableArray array];
        FSEventStreamEventFlags signals = 0;
        uint64_t cursor = 0;
        for (size_t i = 0; i < count; ++i) {
            FSEventStreamEventFlags f = flags[i];
            signals |= f & (Lost | kFSEventStreamEventFlagHistoryDone);
            if ((signals & Lost) || (f & kFSEventStreamEventFlagHistoryDone)) continue;
            cursor = MAX(cursor, ids[i]);
            if ((f & Kinds) && (f & Changes)) {
                NSDictionary *item = items[i];
                id inode = item[(__bridge NSString *)kFSEventStreamEventExtendedFileIDKey];
                [changes addObject:@[
                    item[(__bridge NSString *)kFSEventStreamEventExtendedDataPathKey],
                    @(f & (Kinds | Changes)), inode ?: [NSNull null]
                ]];
            }
        }
        if (signals & Lost) {
            target->receive(target->folder, 0, NULL, signals);
            return;
        }
        NSData *data = [NSJSONSerialization dataWithJSONObject:changes options:0 error:NULL];
        NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
        target->receive(target->folder, cursor, json.UTF8String, signals);
    }
}

int files_watch(const char *root, uint64_t since, Receive receive, int folder) {
    @autoreleasepool {
        Target *target = malloc(sizeof(Target));
        target->receive = receive;
        target->folder = folder;
        FSEventStreamContext ctx = {0, target, NULL, NULL, NULL};
        NSArray *paths = @[[[NSFileManager defaultManager]
            stringWithFileSystemRepresentation:root length:strlen(root)]];
        FSEventStreamRef stream = FSEventStreamCreate(NULL, record, &ctx,
            (__bridge CFArrayRef)paths, since, 0.4,
            kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagUseCFTypes |
            kFSEventStreamCreateFlagWatchRoot | kFSEventStreamCreateFlagUseExtendedData);
        if (!stream) return 0;
        FSEventStreamSetDispatchQueue(stream, dispatch_get_main_queue());
        return FSEventStreamStart(stream) ? 1 : 0;
    }
}

void files_run(void) { dispatch_main(); }
