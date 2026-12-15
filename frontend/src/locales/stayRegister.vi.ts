/**
 * Vietnamese texts of the "Sổ Tạm đình chỉ" and "Sổ Đình chỉ" registers. The server answers with CODES
 * (`backend/src/stay-register`); the sentences are here. `errors.test.ts` fails when a code has none.
 */
import {
  StayAlertLevel,
  StayEntryStatus,
  StayRecordKind,
  StayRegisterKind,
  StayReviewPeriod,
  StaySource,
  type KetQuaPhucHoiVuAn,
  type KetQuaPhucHoiVuViec,
} from '@/shared/enums/generated';

export const stayRegister = {
  /** A cell the case's field policy hides from this person (BR-18). */
  restricted: 'Hạn chế',
  /** The custody unit of an entry whose team was stopped: the entry stays, the name says so (E-05, AC-110). */
  unitStopped: (name: string) => `${name} (đã ngừng)`,
  menu: {
    group: 'Tạm đình chỉ – Đình chỉ',
    suspension: 'Sổ tạm đình chỉ',
    discontinuation: 'Sổ đình chỉ',
  },
  description: 'Sổ theo dõi các lần tạm đình chỉ Vụ việc và Vụ án',

  /** Titles of the screens of each register (the three modes of the form: AC-11). */
  titles: {
    [StayRegisterKind.SUSPENSION]: {
      list: 'Sổ tạm đình chỉ',
      create: 'Thêm mới bản ghi sổ tạm đình chỉ',
      view: 'Chi tiết bản ghi sổ tạm đình chỉ',
      edit: 'Cập nhật bản ghi sổ tạm đình chỉ',
    },
    [StayRegisterKind.DISCONTINUATION]: {
      list: 'Sổ đình chỉ',
      create: 'Thêm mới bản ghi sổ đình chỉ',
      view: 'Chi tiết bản ghi sổ đình chỉ',
      edit: 'Cập nhật bản ghi sổ đình chỉ',
    },
  },

  /** The lists of the registers (AC-02, AC-09). */
  list: {
    create: 'Tạo mới',
    open: (code: string) => `Mở bản ghi ${code}`,
    /** The name of the tabs of the two kinds of record. */
    kinds: { [StayRecordKind.INCIDENT]: 'Vụ việc', [StayRecordKind.CASE]: 'Vụ án' },
    kindTab: (kind: string, count: string) => `${kind} (${count})`,
    columns: {
      code: 'Mã',
      crime: 'Điều luật',
      crimeAbbreviation: 'Tội danh',
      content: 'Nội dung',
      receivedOn: 'Ngày tiếp nhận',
      occurredOn: 'Ngày xảy ra',
      severity: 'Phân loại',
      assignmentDecision: 'QĐ phân công',
      prosecutionDecision: 'QĐ khởi tố vụ án',
      accusedCount: 'Số bị can',
      suspensionDecision: 'QĐ TĐC',
      legalBasis: 'Căn cứ',
      limitationEndsOn: 'Thời hiệu',
      fileStatus: 'Tình trạng hồ sơ',
      resolutionResult: 'Kết quả giải quyết',
      custodyTeam: 'Đơn vị lưu giữ',
      custodyOfficer: 'Cán bộ quản lý',
      lastReview: 'Rà soát gần nhất',
      status: 'Trạng thái',
      note: 'Ghi chú',
    },
    crime: (articleNo: number, name: string) => `Điều ${articleNo} · ${name}`,
    /** The actions column; a button locked on a row says why. */
    actions: {
      column: 'Thao tác',
      view: 'Xem chi tiết',
      edit: 'Sửa',
      delete: 'Xoá',
      restore: 'Phục hồi',
      editLocked: 'Bản ghi ngoài phạm vi bạn được sửa.',
      sheetTitle: (code: string) => `Thao tác với ${code}`,
      restoreLoadFailed: 'Không mở được hộp thoại Phục hồi',
      restoreGone: 'Bản ghi không còn hiệu lực nên không phục hồi được. Danh sách đã được đọc lại.',
      close: 'Đóng',
    },
    /** The "Thời hiệu" column (AC-05): the words beside the date. A level is never said by its colour alone. */
    limitation: {
      notApplicable: 'Không áp dụng',
      insufficient: 'Chưa đủ dữ liệu',
      provisional: 'Tạm tính',
      lastDay: 'hôm nay là ngày cuối',
      remaining: (months: number, days: number) =>
        `còn ${[months ? `${months} tháng` : '', days ? `${days} ngày` : ''].filter(Boolean).join(' ')}`,
      overdue: (days: number) => `Đã hết ${days} ngày`,
    },
    /** "Số bị can": the list behind the number. */
    accused: {
      show: (count: number, code: string) => `Xem ${count} bị can của bản ghi ${code}`,
      title: (code: string) => `Bị can của bản ghi ${code}`,
      birthYear: (year: number) => `Năm sinh ${year}`,
      birthYearUnknown: 'Chưa rõ năm sinh',
      loading: 'Đang tải danh sách bị can…',
    },
    /** No filter is set and the list still shows entries in effect only: the register may hold ended ones. */
    empty: (kind: string) => `Sổ chưa có bản ghi ${kind} nào đang hiệu lực`,
    emptyHint:
      'Bấm "Tạo mới" để thêm bản ghi. Muốn xem bản ghi đã kết thúc, chọn ở ô "Trạng thái bản ghi" trong bộ lọc.',
    emptyReadOnly:
      'Chưa có bản ghi nào đang hiệu lực trong phạm vi bạn được xem. Muốn xem bản ghi đã kết thúc, chọn ở ô "Trạng thái bản ghi" trong bộ lọc. Bản ghi mới do người có quyền thêm nhập vào.',
    loadFailed: 'Không tải được danh sách. Dữ liệu trong sổ không bị ảnh hưởng.',
    /** The cards above the list (AC-04). A card with no number says so; it never says 0. */
    cards: {
      active: 'Đang hiệu lực',
      expiringSoon: 'Sắp hết thời hiệu',
      expired: 'Đã hết thời hiệu',
      reviewOverdue: 'Quá kỳ rà soát',
      unlinked: 'Chưa gắn hồ sơ gốc',
      restored: 'Đã phục hồi',
      archived: 'Đã lưu trữ',
    },
    cardsWhat: 'số liệu các thẻ thống kê',
    cardsFailed: 'Máy chủ không trả lời nên chưa có số trên các thẻ. Danh sách và dữ liệu trong sổ không bị ảnh hưởng.',
    retry: 'Thử lại',
    /** After a save from the form (S-02 → S-01): the row is highlighted. */
    saved: (code: string) => `Đã lưu bản ghi ${code}`,
    deleted: (code: string) => `Đã xoá bản ghi ${code}`,
    /**
     * The saved entry is not on page 1 of what is on screen: it is pinned on top of it. Which of the two keeps it away is
     * not known (it may fail a filter, or match and sit on another page), so neither is asserted.
     */
    savedPinned: (code: string) =>
      `Đã lưu bản ghi ${code}. Bản ghi không nằm ở trang đầu của danh sách đang xem (do bộ lọc hoặc thứ tự sắp xếp) nên được ghim ở đầu trang này để dễ thấy.`,
    /** A refusal to read the register: what is missing and who can give it. */
    forbidden: 'Bạn không có quyền xem sổ này. Nhờ quản trị hệ thống cấp quyền xem sổ.',
    refresh: 'Tải lại',
    clearFilters: 'Xóa lọc',
    searchPlaceholder: 'Tìm trong sổ (gõ rồi chọn cột)…',
    /** The filter panel (AC-06). */
    filters: {
      labels: {
        status: 'Trạng thái bản ghi',
        alertLevel: 'Mức cảnh báo',
        severity: 'Phân loại tội phạm',
        crimeId: 'Điều luật',
        assignedTeamId: 'Đơn vị lưu giữ',
        custodyOfficerId: 'Cán bộ quản lý hồ sơ',
        fileStatusId: 'Tình trạng hồ sơ',
        resolutionResultId: 'Kết quả giải quyết',
        source: 'Nguồn',
        importBatchId: 'Lượt nhập',
        alertRun: 'Đợt cảnh báo',
        decisionDateFrom: 'Ngày quyết định từ',
        decisionDateTo: 'Ngày quyết định đến',
        limitationEndsFrom: 'Hết thời hiệu từ ngày',
        limitationEndsTo: 'Hết thời hiệu đến ngày',
        linked: 'Hồ sơ gốc',
        limitationUncomputed: 'Chưa tính được thời hiệu',
        missingDecision: 'Thiếu quyết định',
        missingInfo: 'Thiếu thông tin',
        officerMissing: 'Chưa gán cán bộ hoặc cán bộ đã ngừng',
        noTeam: 'Chưa có đơn vị lưu giữ',
        reviewOverdue: 'Quá kỳ rà soát',
        lastReviewPeriod: 'Kỳ của lần rà soát gần nhất',
      },
      /** An empty status box is not "all": the server then lists the entries in effect (AC-03). */
      statusDefault: '— Mặc định: Đang hiệu lực —',
      statusOfRun: '— Theo lượt nhập: mọi trạng thái —',
      yes: 'Có',
      no: 'Không',
      linkedYes: 'Đã gắn hồ sơ gốc',
      linkedNo: 'Chưa gắn hồ sơ gốc',
      /** The alert levels of BR-10. */
      alertLevels: {
        [StayAlertLevel.NONE]: 'Chưa đến mức cảnh báo',
        [StayAlertLevel.GREEN]: 'Xanh',
        [StayAlertLevel.YELLOW]: 'Vàng',
        [StayAlertLevel.RED]: 'Đỏ',
        [StayAlertLevel.EXPIRED]: 'Đã hết thời hiệu',
      },
      sources: {
        [StaySource.MANUAL]: 'Nhập tay',
        [StaySource.EXCEL]: 'Nhập từ Excel',
        [StaySource.FROM_INCIDENT]: 'Từ Vụ việc',
        [StaySource.FROM_CASE]: 'Từ Vụ án',
        [StaySource.LEGACY]: 'Dữ liệu cũ',
      },
      /** The period of a review (AC-108). */
      reviewPeriods: {
        [StayReviewPeriod.MONTH]: 'Tháng',
        [StayReviewPeriod.HALF_YEAR]: '6 tháng',
        [StayReviewPeriod.YEAR]: 'Năm',
      },
      /** A batch has no name to show yet (the import history comes later): the end of its id tells batches apart. */
      batch: (id: string) => `Lượt ${id.slice(-6)}`,
      alertRunAt: (when: string) => `Thông báo lúc ${when}`,
      batchAt: (when: string) => `Nhập lúc ${when}`,
      reversed: {
        decisionDate: 'Ngày quyết định "từ" đang sau ngày "đến". Sửa một trong hai ngày.',
        limitationEnds: 'Ngày hết thời hiệu "từ" đang sau ngày "đến". Sửa một trong hai ngày.',
      },
    },
  },

  /** The limitation of an entry on its form and in the dialog that suspends an incident (AC-15, AC-45 to AC-48). */
  limitation: {
    title: 'Thời hiệu',
    endsOn: 'Ngày hết thời hiệu',
    calculating: 'Đang tính ngày hết thời hiệu…',
    failed:
      'Chưa tính được ngày hết thời hiệu lúc này. Việc lưu không bị ảnh hưởng: ngày được tính khi lưu.',
    retry: 'Thử lại',
    insufficient: 'Chưa đủ dữ liệu để tính',
    needs: (items: string) => `Cần nhập: ${items}.`,
    needSeverity: 'Phân loại',
    needDates: 'Ngày xảy ra hoặc Ngày tiếp nhận',
    provisional: 'Tạm tính',
    provisionalHint: 'Tính từ ngày tiếp nhận vì chưa có ngày xảy ra. Bổ sung Ngày xảy ra thì ngày được tính lại.',
    notApplicable: 'Không áp dụng',
    notApplicableHint: 'Bản ghi này không áp dụng thời hiệu nên không có mức cảnh báo.',
    byHand: 'Sửa tay',
    reason: (text: string) => `Lý do: ${text}`,
    ended: 'Bản ghi đã kết thúc: giữ ngày hết thời hiệu lúc kết thúc.',
    anchors: { OCCURRED_ON: 'Ngày xảy ra', RECEIVED_ON: 'Ngày tiếp nhận' },
    /** The hint of the dialog that suspends a record again, when the limitation was set by hand the time before (AC-123). */
    previousManual: {
      byHand: (date: string, reason: string | null) =>
        reason ? `Lần trước đã sửa tay: ${date}, lý do ${reason}.` : `Lần trước đã sửa tay: ${date}.`,
      notApplicable: (reason: string | null) =>
        reason
          ? `Lần trước đã đặt "Không áp dụng thời hiệu", lý do ${reason}.`
          : 'Lần trước đã đặt "Không áp dụng thời hiệu".',
      byRule: 'Lần này ngày hết thời hiệu vẫn tính theo quy tắc, không tự điền lại giá trị cũ. Cần dùng lại thì sửa tay sau khi lưu.',
    },
    /** "Ngày xảy ra 08/03/2018 + 10 năm". */
    explanation: (anchor: string, day: string, years: number) => `${anchor} ${day} + ${years} năm`,
    adjust: {
      manual: 'Sửa tay',
      notApplicable: 'Không áp dụng thời hiệu',
      recompute: 'Tính lại theo quy tắc',
      saveFirst: 'Lưu hoặc huỷ các thay đổi đang nhập rồi mới sửa thời hiệu được.',
      titles: {
        MANUAL: 'Sửa tay ngày hết thời hiệu',
        NOT_APPLICABLE: 'Không áp dụng thời hiệu',
        RECOMPUTE: 'Tính lại thời hiệu theo quy tắc',
      },
      fields: { endsOn: 'Ngày hết thời hiệu mới', reason: 'Lý do' },
      required: 'Bắt buộc nhập ô này.',
      notApplicableWarning: 'Bản ghi sẽ không có ngày hết thời hiệu, không có mức cảnh báo và không nhận thông báo chuông.',
      recomputeWarning: 'Ngày hết thời hiệu trở về giá trị tính theo quy tắc. Ngày đã sửa tay không còn.',
      recomputeResult: 'Theo quy tắc, ngày hết thời hiệu sẽ là:',
      confirm: { MANUAL: 'Lưu ngày sửa tay', NOT_APPLICABLE: 'Đánh dấu không áp dụng', RECOMPUTE: 'Tính lại' },
      saving: 'Đang lưu…',
      cancel: 'Huỷ',
      close: 'Đóng',
      reload: 'Tải lại bản ghi',
      done: {
        MANUAL: 'Đã lưu ngày hết thời hiệu sửa tay.',
        NOT_APPLICABLE: 'Đã đánh dấu không áp dụng thời hiệu.',
        RECOMPUTE: 'Đã tính lại ngày hết thời hiệu theo quy tắc.',
      },
    },
  },

  /** The form of an entry (S-02, S-04): create, read, edit, delete (AC-11, AC-13, AC-16, AC-17, AC-20, AC-70). */
  form: {
    sections: {
      general: 'Thông tin chung',
      decision: 'Quyết định và căn cứ',
      accused: 'Bị can',
      limitation: 'Thời hiệu và rà soát',
      history: 'Lịch sử',
    },
    /** The tabs of the form (AC-11); a tab holding cells in error says how many. */
    tabs: {
      general: 'Thông tin chung',
      decision: 'Quyết định và căn cứ',
      accused: 'Bị can',
      limitation: 'Thời hiệu và rà soát',
      history: 'Lịch sử',
      withErrors: (label: string, count: number) => `${label} (${count} lỗi)`,
    },
    accusedNone: 'Chưa xác định bị can',
    /** The tab "Bị can" (AC-19): rows of people, each with the decisions that concern them. */
    accused: {
      add: 'Thêm bị can',
      /** Said in place of the rows when the entry has none: valid, a case suspended because nobody is accused yet (E-13). */
      noneHint: 'Bấm "Thêm bị can" khi đã xác định được người bị can.',
      /** Said when an entry that is being typed has none yet: they are saved with it. */
      newHint: 'Bị can được lưu cùng bản ghi.',
      rowTitle: (position: number) => `Bị can ${position}`,
      remove: (position: number) => `Xoá bị can ${position}`,
      moveUp: (position: number) => `Chuyển bị can ${position} lên`,
      moveDown: (position: number) => `Chuyển bị can ${position} xuống`,
      pickSubject: 'Chọn từ đối tượng của vụ án',
      pickSubjectPlaceholder: 'Chọn đối tượng...',
      noSubjects: 'Vụ án này chưa có đối tượng nào để chọn.',
      subjectsFailed: 'Không tải được danh sách đối tượng của vụ án. Vẫn nhập tay được.',
      fields: {
        fullName: 'Họ và tên',
        birthYear: 'Năm sinh',
        prosecutionDecisionNumber: 'Số QĐ khởi tố bị can',
        prosecutionDecisionDate: 'Ngày QĐ khởi tố bị can',
        stayDecisionNumber: {
          [StayRegisterKind.SUSPENSION]: 'Số QĐ tạm đình chỉ bị can',
          [StayRegisterKind.DISCONTINUATION]: 'Số QĐ đình chỉ bị can',
        },
        stayDecisionDate: {
          [StayRegisterKind.SUSPENSION]: 'Ngày QĐ tạm đình chỉ bị can',
          [StayRegisterKind.DISCONTINUATION]: 'Ngày QĐ đình chỉ bị can',
        },
      },
      nameRequired: 'Nhập họ và tên bị can.',
      birthYearRange: (lastYear: number) => `Năm sinh phải từ 1900 đến ${lastYear}.`,
      fixErrors: 'Có bị can chưa hợp lệ: xem các ô báo lỗi ở tab Bị can.',
      /** The tab is read, not edited: the entry is shown, or restored (only the note is edited then). */
      readOnly: 'Chỉ xem: bản ghi không ở chế độ sửa.',
      restoredReadOnly: 'Bản ghi đã phục hồi: chỉ còn sửa được Ghi chú.',
    },
    /** A stored entry that cannot be shown: gone, or not for this person. Two sentences, never one for both. */
    notFound: 'Không tìm thấy bản ghi này. Bản ghi có thể đã bị xoá, hoặc địa chỉ không đúng.',
    noPermission: 'Bạn không có quyền xem bản ghi này. Nhờ quản trị hệ thống cấp quyền, hoặc quay về danh sách.',
    fields: {
      recordKind: 'Loại hồ sơ',
      crime: 'Điều luật',
      crimeAbbreviation: 'Tội danh (viết tắt)',
      content: 'Nội dung',
      receivedOn: 'Ngày tiếp nhận',
      occurredOn: 'Ngày xảy ra',
      severity: 'Phân loại',
      assignmentDecisionNumber: 'Số QĐ phân công',
      assignmentDecisionDate: 'Ngày QĐ phân công',
      prosecutionDecisionNumber: 'Số QĐ khởi tố vụ án',
      prosecutionDecisionDate: 'Ngày QĐ khởi tố vụ án',
      decisionNumber: {
        [StayRegisterKind.SUSPENSION]: 'Số QĐ tạm đình chỉ',
        [StayRegisterKind.DISCONTINUATION]: 'Số QĐ đình chỉ',
      },
      decisionDate: {
        [StayRegisterKind.SUSPENSION]: 'Ngày QĐ tạm đình chỉ',
        [StayRegisterKind.DISCONTINUATION]: 'Ngày QĐ đình chỉ',
      },
      reasonCodes: 'Lý do tạm đình chỉ',
      legalBasisClause: 'Căn cứ (điểm, khoản, điều)',
      legalBasisContent: 'Căn cứ (nội dung)',
      fileStatus: 'Tình trạng hồ sơ',
      resolutionResult: 'Kết quả giải quyết',
      assignedTeam: 'Đơn vị lưu giữ',
      custodyOfficer: 'Cán bộ quản lý',
      note: 'Ghi chú',
    },
    subtitle: (code: string) => `Mã bản ghi ${code}`,
    subtitleNew: 'Mã bản ghi được cấp khi lưu',
    /** What the source record was before it entered the register, and which time this is (BR-04, BR-07). */
    previousStatus: (status: string) => `Trạng thái trước: ${status}`,
    previousPhase: (phase: string) => `Giai đoạn trước: ${phase}`,
    sequenceNo: (times: number) => `Lần thứ ${times}`,
    status: (status: string) => `Trạng thái: ${status}`,
    source: (source: string) => `Nguồn: ${source}`,
    /** The incident or case the entry is about (BR-18, AC-103). */
    sourceRecord: {
      label: (kind: string) => `Hồ sơ gốc (${kind}):`,
      /** A link to a record whose code and name are hidden from this person. */
      open: (kind: string) => `Mở ${kind}`,
      deleted: 'Hồ sơ gốc đã bị xoá',
    },
    /** What was recorded when the entry was restored (L5). */
    restoration: {
      title: 'Phục hồi',
      decisionNumber: 'Số QĐ phục hồi',
      decisionDate: 'Ngày QĐ phục hồi',
      basis: 'Căn cứ phục hồi',
      result: 'Kết quả phục hồi',
    },
    /** In place of "Phục hồi" when the server offers none (SPEC L5). */
    restoreBlockedByFutureDecision:
      'Ngày quyết định tạm đình chỉ đang sau hôm nay nên chưa phục hồi được. Sửa Ngày QĐ tạm đình chỉ trước.',
    viewing: 'Đang xem, bấm Sửa để thay đổi',
    loading: 'Đang tải bản ghi…',
    backToList: 'Về danh sách',
    required: 'Bắt buộc nhập ô này.',
    checkErrors: 'Chưa lưu được. Sửa các ô sau:',
    save: 'Lưu',
    saving: 'Đang lưu…',
    edit: 'Sửa',
    delete: 'Xoá',
    cancelConfirm: 'Các thay đổi chưa lưu sẽ mất. Vẫn rời form?',
    resetConfirm: 'Làm trống mọi ô đã nhập?',
    changed: {
      title: 'Bản ghi đã được người khác thay đổi',
      reload: 'Tải lại',
      reloadConfirm: 'Các thay đổi chưa lưu sẽ mất. Vẫn tải lại bản ghi?',
    },
    /** The server answered a repeated save with the entry an earlier save created, for other data than on the form. */
    replayed: (code: string) =>
      `Một lần lưu trước đã tạo bản ghi ${code} (phản hồi bị mất), với dữ liệu khác dữ liệu đang có trên form. Dữ liệu đang có trên form CHƯA được lưu. Mở bản ghi ${code} để kiểm tra, hoặc bấm Lưu lần nữa để tạo bản ghi mới với dữ liệu này.`,
    openEntry: (code: string) => `Mở bản ghi ${code}`,
    optionsFailed: 'Không tải được danh sách để chọn. Giá trị đã lưu không bị ảnh hưởng.',
    /** The officer of an entry kept as a name only (BR-37: no account matched). */
    officerNameOnly: (name: string) => `Cán bộ ghi trong sổ, chưa gắn tài khoản: ${name}`,
    retry: 'Thử lại',
    duplicate: {
      title: 'Trùng quyết định',
      message: (code: string) => `Bản ghi ${code} đã có QĐ này. Mở bản ghi đó hay vẫn lưu?`,
      hidden:
        'Sổ đã có một bản ghi cùng số, ngày quyết định và đơn vị lưu giữ, nằm ngoài phạm vi bạn được xem. Vẫn lưu?',
      open: 'Mở bản ghi đã có',
      saveAnyway: 'Vẫn lưu',
      back: 'Quay lại sửa',
    },
    /** The warning of an entry whose decision another entry records too (BR-15). */
    sameDecision: (codes: string) => `Cùng số, ngày quyết định và đơn vị lưu giữ với bản ghi ${codes}.`,
    /** The edit address of an entry this person may not change. */
    notEditable:
      'Bạn không được sửa bản ghi này (chưa có quyền sửa sổ, hoặc bản ghi ngoài phạm vi ghi của bạn) nên màn mở ở chế độ xem.',
    /** A restored entry (AC-40): read-only but for the note. */
    /** What reads a cell that the server locks (`lockedFields`): the cell is read-only and this says how it changes. */
    locked: {
      governed: 'Đổi bằng hành động pháp lý tại Vụ án',
    },
    restoredNoteOnly: 'Bản ghi đã phục hồi: chỉ còn sửa được Ghi chú, các ô khác giữ nguyên.',
    restore: 'Phục hồi',
    remove: {
      title: 'Xoá bản ghi',
      counting: 'Đang đếm dữ liệu đi kèm…',
      message: (code: string, accused: number, reviews: number) =>
        `Xoá bản ghi ${code}? Bản ghi có ${accused} bị can và ${reviews} dòng rà soát; tất cả bị xoá cùng bản ghi và không khôi phục được.`,
      confirm: 'Xoá bản ghi',
      cancel: 'Không xoá',
    },
  },

  /** The status of an entry; the server words the same codes (`STAY_ENTRY_STATUS_LABEL`). */
  status: {
    [StayEntryStatus.ACTIVE]: 'Đang hiệu lực',
    [StayEntryStatus.RESTORED]: 'Đã phục hồi',
    [StayEntryStatus.EXPIRED]: 'Hết thời hiệu',
    [StayEntryStatus.MOVED_TO_DISCONTINUATION]: 'Chuyển đình chỉ',
    [StayEntryStatus.MERGED]: 'Đã gộp',
    [StayEntryStatus.RECONCILED]: 'Đóng do đối soát',
  },

  notFound: {
    title: 'Không tìm thấy trang',
    body: 'Trang này không có, hoặc tính năng chưa được bật.',
    home: 'Về trang Tổng quan',
  },
  flagsUnread: {
    message: 'Chưa kiểm tra được tính năng đã bật hay chưa vì không hỏi được máy chủ.',
    retry: 'Thử lại',
  },

  forbidden: 'Bạn không có quyền thực hiện thao tác này.',
  unavailable: 'Không tìm thấy. Tính năng có thể đang tắt.',
  networkError: 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.',
  unknownError: 'Không thực hiện được. Thử lại; nếu vẫn lỗi, báo quản trị hệ thống.',

  /** The link of a refused delete to the entry that stands in the way (AC-103). */
  openEntryOfRecord: (code: string) => `Mở bản ghi ${code}`,
  /** By code of `stay-register.codes.ts`. */
  errors: {
    STAY_TRANSITION_NOT_ALLOWED:
      'Trạng thái hiện tại của bản ghi không cho phép thao tác này. Tải lại bản ghi để xem trạng thái mới nhất.',
    STAY_REGISTER_RECORD_KIND_INVALID: 'Sổ đình chỉ chỉ nhận hồ sơ Vụ án.',
    STAY_ARCHIVE_NOT_ENDED:
      'Chỉ lưu trữ được bản ghi đã kết thúc. Bản ghi đang hiệu lực còn thời hiệu phải theo dõi.',
    STAY_ALREADY_ARCHIVED: 'Bản ghi đã được lưu trữ.',
    STAY_NOT_ARCHIVED: 'Bản ghi không nằm trong mục lưu trữ nên không có gì để khôi phục.',
    STAY_DECISION_GOVERNED_BY_CASE:
      'Vụ án đã nhận quản trị: số, ngày quyết định, lý do và căn cứ chỉ đổi bằng hành động pháp lý tại Vụ án.',
    STAY_DELETE_EVER_LINKED: 'Bản ghi đã từng gắn hồ sơ gốc nên không xoá được. Khi bản ghi đã kết thúc, lưu trữ để ẩn khỏi sổ.',
    STAY_DELETE_SOURCE_NOT_HAND_ENTERED: 'Chỉ xoá được bản ghi nhập tay hoặc nhập từ Excel.',
    STAY_DELETE_NOT_ACTIVE: 'Chỉ xoá được bản ghi đang hiệu lực. Bản ghi đã kết thúc thì lưu trữ.',
    STAY_DELETE_WITH_DATA_ADMIN_ONLY: 'Chỉ quản trị viên được xoá kèm dữ liệu. Bản ghi đã kết thúc thì lưu trữ để ẩn khỏi sổ.',
    STAY_DELETE_CODE_MISMATCH: 'Mã gõ lại không khớp với mã của bản ghi. Gõ đúng mã để xác nhận xoá.',
    STAY_UNDO_NOTHING_TO_UNDO:
      'Bản ghi này không có lần phục hồi hay ghi nhận hết thời hiệu nào để huỷ. Tải lại bản ghi để xem trạng thái mới nhất.',
    STAY_UNDO_WINDOW_PASSED:
      'Đã quá thời hạn huỷ. Chỉ huỷ được trong số ngày quy định kể từ ngày phục hồi hoặc ghi nhận; sau đó phải sửa bằng một thao tác mới trên hồ sơ.',
    STAY_UNDO_RECORD_MOVED_ON:
      'Hồ sơ gốc đã sang trạng thái khác (hoặc bản ghi kế tiếp đã được dùng) kể từ lần này, nên không kéo ngược về được. Xem trạng thái hiện tại của hồ sơ rồi xử lý ở đó.',
    STAY_UNDO_NEEDS_LEGAL_ACTION:
      'Bản ghi gắn Vụ án: muốn đưa Vụ án trở lại thì lập hành động pháp lý mới tại Vụ án, không huỷ ở sổ.',
    STAY_SUSPENSION_ALREADY_PENDING:
      'Vụ án đang có một hành động tạm đình chỉ chờ duyệt. Chờ hành động đó được thực hiện hoặc bị từ chối rồi mới trình hành động khác.',
    STAY_UNMERGE_TARGET_CHANGED:
      'Không bỏ gộp được vì bản ghi đích đã thay đổi kể từ lúc gộp, bỏ gộp sẽ ghi đè việc đã làm sau đó. Các ô đã đổi được nêu cùng lời báo này.',
    STAY_RECORD_HAS_ACTIVE_ENTRY:
      'Chỉ xoá được hồ sơ ở trạng thái Tiếp nhận, và hồ sơ này đang có bản ghi “Đang hiệu lực” trong sổ tạm đình chỉ / đình chỉ. Xử lý bản ghi đó trước (mở bản ghi theo liên kết nếu có).',
    STAY_RECONCILE_ADMIN_ONLY: 'Chỉ quản trị viên được đóng bản ghi do đối soát.',

    STAY_RESTORE_TARGET_REQUIRED:
      'Không rõ trạng thái trước khi tạm đình chỉ. Chọn trạng thái Vụ việc sẽ trở về.',
    STAY_RESTORE_TARGET_NOT_ALLOWED:
      'Vụ việc không trở về được trạng thái đã chọn. Chọn trạng thái khác; "Đã phân công" cần Vụ việc đã có người được phân công.',
    STAY_RESTORE_DATE_BEFORE_DECISION:
      'Ngày quyết định phục hồi không được trước ngày của quyết định tạm đình chỉ hoặc đình chỉ được phục hồi.',
    STAY_RESTORE_LIMITATION_EXPIRED:
      'Bản ghi đã hết thời hiệu nên không phục hồi được. Người có quyền sửa thời hiệu cần sửa ngày hết thời hiệu kèm lý do trước.',
    STAY_RESTORE_LIMITATION_UNREADABLE:
      'Bạn không được xem thời hiệu của hồ sơ này nên không phục hồi được. Người được xem thời hiệu phải thực hiện việc phục hồi.',
    STAY_RESTORE_RECORD_UNSUPPORTED:
      'Ở sổ chỉ phục hồi được bản ghi gắn Vụ việc. Bản ghi gắn Vụ án phục hồi bằng hành động pháp lý trong form Vụ án; bản ghi chưa gắn hồ sơ phải gắn hoặc tạo hồ sơ gốc trước.',

    STAY_CASE_CREATE_STATUS_NOT_ALLOWED:
      'Không tạo được Vụ án ở trạng thái Tạm đình chỉ hoặc Đình chỉ. Tạo Vụ án ở trạng thái khác, sau đó ra quyết định tạm đình chỉ hoặc đình chỉ.',
    STAY_REQUIRED_FIELD_MISSING: 'Chưa nhập đủ các ô bắt buộc.',
    STAY_DATE_INVALID: 'Ngày không hợp lệ.',
    STAY_DECISION_DATE_IN_FUTURE: 'Ngày quyết định không được sau hôm nay.',
    STAY_DECISION_DATE_BEFORE_RECEIPT: 'Ngày quyết định không được trước ngày tiếp nhận.',
    STAY_OCCURRED_AFTER_RECEIPT: 'Ngày xảy ra không được sau ngày tiếp nhận.',
    STAY_OCCURRED_IN_FUTURE: 'Ngày xảy ra không được sau hôm nay.',
    STAY_OCCURRED_AFTER_DETECTED: 'Ngày xảy ra không được sau Ngày phát hiện của Vụ việc.',
    STAY_BIRTH_YEAR_OUT_OF_RANGE: 'Năm sinh phải từ 1900 đến năm nay.',
    STAY_DECISION_NUMBER_TOO_LONG: 'Số quyết định không được dài quá 50 ký tự.',
    STAY_DIRECTORY_ENTRY_UNKNOWN: 'Giá trị đã chọn không còn trong danh mục. Chọn lại.',

    STAY_RECORD_NOT_FOUND: 'Không tìm thấy hồ sơ gốc. Hồ sơ có thể đã bị xoá.',
    STAY_RECORD_CHANGED: 'Hồ sơ đã thay đổi: có người khác vừa sửa. Tải lại rồi thực hiện lại.',
    STAY_RECORD_ALREADY_IN_REGISTER: 'Hồ sơ đã có một bản ghi đang hiệu lực trong sổ này.',
    STAY_RECORD_STATUS_NOT_ALLOWED: 'Trạng thái hiện tại của hồ sơ không cho phép thao tác này.',
    STAY_REQUEST_KEY_REUSED:
      'Lần lưu này đã được dùng cho hồ sơ khác. Đóng hộp thoại, mở lại rồi lưu.',
    STAY_RECORD_NOT_IN_REGISTER: 'Hồ sơ không có bản ghi đang hiệu lực trong sổ.',
    STAY_RECORD_NOT_RECEIVED:
      'Hồ sơ đang chờ xác nhận nhận (vừa được giao cho tổ khác hoặc chưa được nhận). Chỉ thực hiện được sau khi hồ sơ được xác nhận nhận.',
    STAY_LINK_RECORD_NOT_ATTACHABLE:
      'Hồ sơ này không nhận được bản ghi: hồ sơ phải ở đúng trạng thái của sổ (Tạm đình chỉ cho sổ Tạm đình chỉ, Đình chỉ cho sổ Đình chỉ) và bản ghi chỉ gộp được vào bản ghi của cùng một sổ.',
    STAY_LINK_RECORD_HAS_NO_ACTIVE_ENTRY:
      'Hồ sơ này không có bản ghi đang hiệu lực để gộp vào. Tải lại danh sách hồ sơ rồi chọn lại.',

    STAY_DISCONTINUE_DATE_BEFORE_SUSPENSION:
      'Ngày quyết định đình chỉ không được trước ngày quyết định tạm đình chỉ.',
    STAY_DISCONTINUE_CASE_NOT_SUSPENDED:
      'Vụ án không ở trạng thái Tạm đình chỉ nên không dùng được hành động này.',
    STAY_DISCONTINUE_GROUND_IS_EXPIRY:
      'Hành động này chỉ nhận căn cứ khác thời hiệu. Vụ án hết thời hiệu: trình "Vụ án tạm đình chỉ hết thời hiệu" trước, sau đó trình "Ra QĐ đình chỉ đối với vụ án tạm đình chỉ hết thời hiệu".',

    STAY_EXPIRY_NOT_CONFIRMED:
      'Bản ghi tạm đình chỉ chưa được xác nhận hết thời hiệu. Trình "Vụ án tạm đình chỉ hết thời hiệu" và thực hiện trước, sau đó mới đình chỉ do hết thời hiệu.',
    STAY_EXPIRY_FACTS_NOT_ACCEPTED:
      'Đình chỉ do hết thời hiệu không nhận "Phân loại tội phạm" và "Ngày xảy ra" gửi kèm hành động. Cần sửa thì sửa tại hồ sơ Vụ án trước; thời hiệu đổi thì trình "Vụ án tạm đình chỉ hết thời hiệu" và thực hiện lại.',

    STAY_EXPIRY_NOT_REACHED:
      'Bản ghi còn thời hiệu nên chưa ghi nhận hết thời hiệu được. Người có quyền sửa thời hiệu cần sửa ngày hết thời hiệu kèm lý do trước, nếu ngày đang ghi sai.',
    STAY_EXPIRY_LIMITATION_UNREADABLE:
      'Bạn không được xem thời hiệu của hồ sơ này nên không ghi nhận hết thời hiệu được. Người được xem thời hiệu phải thực hiện việc này.',
    STAY_CASE_UNDER_GOVERNANCE:
      'Vụ án đã nhận quản trị: thao tác này đi bằng hành động pháp lý tại Vụ án, không đổi trực tiếp từ sổ.',
    STAY_ENTRY_NOT_FOUND: 'Không tìm thấy bản ghi, hoặc bạn không có quyền xem bản ghi này.',
    STAY_ENTRY_CHANGED: 'Bản ghi đã thay đổi: có người khác vừa sửa. Tải lại để xem nội dung mới.',
    STAY_ENTRY_REQUEST_KEY_REUSED:
      'Lần lưu này đã được dùng cho một bản ghi khác. Mở lại form thêm mới rồi lưu.',
    STAY_DUPLICATE_DECISION: 'Sổ đã có bản ghi cùng số và ngày quyết định.',
    STAY_CUSTODY_OUT_OF_REACH:
      'Đơn vị lưu giữ hoặc cán bộ quản lý đã chọn nằm ngoài phạm vi bạn được ghi. Chọn trong phạm vi của bạn.',
    STAY_UNIT_STOPPED:
      'Tổ lưu giữ bản ghi đã ngừng hoạt động. Chọn một tổ đang hoạt động ở ô Đơn vị lưu giữ rồi lưu lại.',
    STAY_BULK_FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này với bản ghi này.',
    STAY_BULK_ITEM_FAILED: 'Không thực hiện được với bản ghi này. Tải lại danh sách rồi thử lại.',
    STAY_ENTRY_DELETE_HAS_LINKS:
      'Bản ghi đang liên kết với bản ghi khác nên không xoá thường được. Lưu trữ bản ghi, hoặc nhờ quản trị viên xoá kèm dữ liệu.',
    STAY_LIMITATION_ENTRY_ENDED:
      'Bản ghi đã kết thúc nên giữ nguyên thời hiệu lúc kết thúc, không sửa được nữa.',
    STAY_ENTRY_RESTORED_NOTE_ONLY: 'Bản ghi đã phục hồi chỉ còn sửa được Ghi chú.',
    STAY_ACCUSED_ONLY_FOR_CASE: 'Chỉ bản ghi của Vụ án mới có danh sách bị can.',

    STAY_REVIEW_ENTRY_ENDED: 'Bản ghi đã kết thúc nên không ghi nhận hay đính chính rà soát được.',
    STAY_REVIEW_DATE_IN_FUTURE: 'Ngày rà soát không được sau hôm nay.',
    STAY_REVIEW_DATE_BEFORE_DECISION: 'Ngày rà soát không được trước ngày quyết định.',
    STAY_REVIEW_NOT_FOUND: 'Không tìm thấy dòng rà soát cần đính chính. Tải lại bản ghi rồi chọn lại.',
    STAY_REVIEW_NOT_CORRECTABLE:
      'Dòng này đã được đính chính hoặc là dòng đính chính. Ghi nhận một lần rà soát mới.',

    STAY_SETTING_NOT_POSITIVE: 'Giá trị phải là số nguyên lớn hơn 0.',
    STAY_SETTING_TOO_LARGE: 'Giá trị vượt quá mức cho phép.',
    STAY_SETTING_THRESHOLDS_NOT_DECREASING:
      'Ba ngưỡng cảnh báo phải giảm dần: Xanh lớn hơn Vàng, Vàng lớn hơn Đỏ.',
  } as Record<string, string>,

  /**
   * By code of the legal actions of a case (`cases/governance`): an action no published rule version names yet
   * (BR-42, AC-113). The Case form and the register screens say it in the same words.
   */
  legalActionErrors: {
    ACTION_NOT_IN_PUBLISHED_RULE: 'Chưa dùng được: phiên bản quy tắc chứa hành động này chưa được phát hành',
  } as Record<string, string>,
  /** The choice of the ground of `DISCONTINUE_SUSPENDED` on the case screen. */
  legalActionGroundLabel: 'Căn cứ đình chỉ',

  /** By code of a cell the Excel import could not read (`stay-import/cell-parsers.ts`). */
  importCellErrors: {
    STAY_IMPORT_DATE_UNREADABLE: 'Không đọc được ngày. Ghi theo dạng ngày/tháng/năm, ví dụ 26/07/1999.',
    STAY_IMPORT_DATE_PAIR_UNREADABLE:
      'Không đọc được ô ngày tiếp nhận/ngày xảy ra. Ghi một ngày dd/mm/yyyy (ngày xảy ra), hoặc hai ngày trên hai dòng (Alt+Enter): ngày tiếp nhận trước, ngày xảy ra sau. Chỉ có ngày tiếp nhận thì dòng dưới ghi "-".',
    STAY_IMPORT_DATE_NOT_A_DAY: 'Ngày này không có trên lịch. Ghi ngày dạng dd/mm/yyyy.',
    STAY_IMPORT_DATE_YEAR_OUT_OF_RANGE: 'Năm phải từ 1900 đến 9999.',
    STAY_IMPORT_CELL_VALUE_UNSUPPORTED:
      'Ô chứa kiểu dữ liệu không đọc được (đúng/sai, lỗi công thức, số lẻ, hoặc ngày đặt ở ô số).',
    STAY_IMPORT_CELL_TOO_MANY_LINES:
      'Ô có quá nhiều dòng: ô "số và ngày" tối đa hai dòng, ô số một dòng.',
    STAY_IMPORT_CELL_NUMBER_CONTAINS_DATE:
      'Số và ngày đang viết chung một dòng. Xuống dòng giữa số và ngày.',
  } as Record<string, string>,

  /** By code of the Excel import (`stay-import/stay-import.codes.ts`): a refused file, a finding about a row. */
  importErrors: {
    STAY_IMPORT_FILE_NOT_XLSX: 'Tệp phải là bảng tính Excel .xlsx. Mở tệp bằng Excel, lưu lại dạng .xlsx rồi chọn lại.',
    STAY_IMPORT_FILE_TOO_LARGE: 'Tệp lớn hơn 5 MB. Tách tệp thành nhiều tệp nhỏ hơn rồi nhập lần lượt.',
    STAY_IMPORT_FILE_HAS_MACRO: 'Tệp có macro nên không được nhận. Chép dữ liệu sang tệp mẫu tải về rồi nhập tệp đó.',
    STAY_IMPORT_FILE_HAS_EXTERNAL_LINK:
      'Tệp có công thức hoặc kết nối trỏ ra tệp khác nên không được nhận. Chép dữ liệu dạng giá trị sang tệp mẫu rồi nhập.',
    STAY_IMPORT_FILE_UNREADABLE: 'Tệp bị hỏng hoặc không đọc được. Mở tệp bằng Excel, lưu lại rồi chọn lại.',
    STAY_IMPORT_SHEET_NOT_FOUND: 'Tệp không có sheet của tệp mẫu. Tên sheet phải là một trong: Vụ việc TĐC, Vụ án TĐC, Vụ án ĐC.',
    STAY_IMPORT_SHEET_NOT_PERMITTED: 'Bạn không có quyền nhập vào sổ của sheet này. Chọn sheet khác.',
    STAY_IMPORT_SHEET_OF_OTHER_REGISTER:
      'Sheet này không thuộc sổ đang nhập. Sổ đình chỉ chỉ nhận Vụ án: dùng sheet Vụ án ĐC; Sổ tạm đình chỉ dùng sheet Vụ việc TĐC hoặc Vụ án TĐC.',
    STAY_IMPORT_HEADER_MISMATCH: 'Tiêu đề cột không đúng tệp mẫu. Sửa các ô tiêu đề cho đúng tệp mẫu, hoặc chép dữ liệu sang tệp mẫu.',
    STAY_IMPORT_TOO_MANY_ROWS: 'Tệp có hơn 5.000 dòng dữ liệu. Tách tệp rồi nhập lần lượt.',
    STAY_IMPORT_NO_ROWS: 'Sheet đã chọn không có dòng dữ liệu nào.',
    STAY_IMPORT_FILE_CONTENT_TOO_LARGE: 'Tệp chứa quá nhiều chữ cho một lần nhập. Tách tệp thành nhiều tệp nhỏ hơn rồi nhập lần lượt.',
    STAY_IMPORT_PREVIEW_NOT_FOUND: 'Không tìm thấy bản xem trước này. Chọn lại tệp để xem trước.',
    STAY_IMPORT_PREVIEW_OTHER_USER: 'Bản xem trước này của người khác tạo, chỉ người đó mới xác nhận được. Chọn lại tệp để tạo bản của bạn.',
    STAY_IMPORT_PREVIEW_USED: 'Bản xem trước này đã được xác nhận rồi, không nhập lại lần nữa. Xem danh sách để kiểm tra các dòng đã nhập.',
    STAY_IMPORT_PREVIEW_EXPIRED: 'Bản xem trước đã quá 30 phút nên hết hiệu lực. Chọn lại tệp để xem trước rồi xác nhận.',
    STAY_IMPORT_CONFIRM_BLOCKED: 'Còn dòng có lỗi chặn nên chưa nhập được dòng nào. Sửa tệp rồi chọn lại tệp.',
    STAY_IMPORT_CHOICE_MISSING: 'Còn dòng trùng bản ghi đã có chưa chọn cách xử lý. Chọn Bỏ qua, Cập nhật hoặc Tạo bản ghi mới cho từng dòng.',
    STAY_IMPORT_CHOICE_NOT_OFFERED: 'Cách xử lý đã chọn không áp dụng được cho dòng này. Chọn lại cho dòng đó.',
    STAY_IMPORT_UPDATE_NOT_PERMITTED: 'Bạn không có quyền sửa bản ghi của sổ này nên không chọn Cập nhật được. Chọn Bỏ qua cho các dòng đó.',
    STAY_IMPORT_ROW_REFUSED: 'Sổ từ chối một dòng khi ghi nên chưa dòng nào được nhập. Xem dòng bị nêu, sửa tệp rồi xem trước lại.',
    STAY_IMPORT_PREVIEW_FILE_DIFFERS: 'Tệp này không phải tệp đã xem trước. Chọn đúng tệp vừa xem trước để tải tệp lỗi.',
    STAY_IMPORT_PREVIEW_RATE_LIMITED: 'Bạn xem trước quá nhiều lần trong một phút. Chờ một lát rồi thử lại.',

    STAY_IMPORT_REQUIRED_CELL_EMPTY: 'Ô bắt buộc đang trống. Điền ô này rồi nhập lại.',
    STAY_IMPORT_SEVERITY_UNKNOWN:
      'Phân loại tội phạm không hợp lệ. Ghi một trong: INT, NT, RNT, ĐBNT (hoặc Ít nghiêm trọng, Nghiêm trọng, Rất nghiêm trọng, Đặc biệt nghiêm trọng).',
    STAY_IMPORT_CRIME_UNKNOWN: 'Điều luật không có trong danh mục tội danh. Ghi số điều, ví dụ 173.',
    STAY_IMPORT_LIMITATION_RAN_OUT:
      'Thời hiệu truy cứu TNHS của dòng này đã hết. Kiểm tra ngày xảy ra và phân loại; dòng vẫn nhập được.',
    STAY_IMPORT_TEAM_UNKNOWN: 'Tên đơn vị lưu giữ không khớp tổ nào đang hoạt động. Ghi đúng tên tổ.',
    STAY_IMPORT_TEAM_OUT_OF_REACH: 'Đơn vị lưu giữ nằm ngoài phạm vi bạn được nhập. Chọn tổ trong phạm vi của bạn.',
    STAY_IMPORT_OFFICER_AMBIGUOUS:
      'Họ tên cán bộ trùng với nhiều tài khoản nên không biết là ai. Để trống ô này, nhập xong thì gán cán bộ trên bản ghi.',
    STAY_IMPORT_YEAR_UNREADABLE: 'Năm sinh phải là số, ví dụ 1980.',
    STAY_IMPORT_CELL_TOO_LONG: 'Ô dài quá số ký tự cho phép. Rút gọn nội dung ô này rồi nhập lại.',
    STAY_IMPORT_DUPLICATE_IN_FILE:
      'Dòng này trùng quyết định (số, ngày, đơn vị lưu giữ) với một dòng khác trong tệp. Bỏ dòng thừa hoặc sửa số quyết định. Sheet Vụ án: các dòng cùng vụ chỉ được gộp khi cùng ghi số và ngày quyết định khởi tố vụ án, mỗi dòng một bị can khác nhau.',
    STAY_IMPORT_DECISION_NUMBER_MISSING: 'Thiếu số quyết định: bản ghi sẽ mang cờ "Thiếu QĐ".',
    STAY_IMPORT_OFFICER_UNMATCHED:
      'Tên cán bộ không khớp tài khoản nào: tên được lưu dạng chữ, bản ghi mang cờ "Chưa gán cán bộ".',
    STAY_IMPORT_LIMITATION_DIFFERS:
      'Ngày hết thời hiệu ghi trong tệp không được dùng: hệ thống tự tính theo phân loại và ngày xảy ra (thiếu hai ô này thì chưa tính được).',
    STAY_IMPORT_LIMITATION_UNREADABLE: 'Không đọc được ngày hết thời hiệu trong tệp; hệ thống dùng ngày tự tính.',
    STAY_IMPORT_TWO_DIGIT_YEAR: 'Năm chỉ có hai chữ số; kiểm tra năm hệ thống đã hiểu.',
    STAY_IMPORT_DIRECTORY_VALUE_UNMATCHED: 'Giá trị không có trong danh mục nên ô này được để trống.',
    STAY_IMPORT_MERGED_CELL_DIFFERS:
      'Ô này khác dòng đầu của cùng vụ: bản ghi lấy theo dòng đầu. Muốn dùng giá trị này thì sửa ô của dòng đầu trong tệp.',
  } as Record<string, string>,
  /** S-10: "Tạm đình chỉ" of an incident, opened from the incident list or form (L1, AC-23 to AC-25). */
  suspendIncident: {
    title: 'Tạm đình chỉ Vụ việc',
    action: 'Tạm đình chỉ',
    loading: 'Đang tải thông tin Vụ việc…',
    loadFailed: 'Không tải được thông tin Vụ việc nên chưa mở được hộp thoại. Chưa có gì được ghi.',
    retry: 'Thử lại',
    fields: {
      decisionNumber: 'Số quyết định',
      decisionDate: 'Ngày quyết định',
      reasons: 'Lý do tạm đình chỉ',
      legalBasisClause: 'Căn cứ (điểm, khoản, điều)',
      legalBasisContent: 'Căn cứ (nội dung)',
      severity: 'Phân loại tội phạm',
      occurredOn: 'Ngày xảy ra',
      custodyTeam: 'Đơn vị lưu giữ',
      custodyOfficer: 'Cán bộ quản lý',
      fileStatus: 'Tình trạng hồ sơ',
      note: 'Ghi chú',
    },
    recordCellsHint: 'Phân loại và ngày xảy ra là ô của Vụ việc: sửa ở đây thì Vụ việc cũng được sửa theo.',
    custodyHint:
      'Mặc định là tổ đang giữ Vụ việc và điều tra viên. Chỉ chọn được đơn vị trong phạm vi bạn được ghi của Sổ tạm đình chỉ.',
    choicesFailed: 'Không tải được danh sách đơn vị và cán bộ. Vẫn lưu được với đơn vị và cán bộ mặc định.',
    severityNone: 'Chưa phân loại',
    pick: 'Gõ để tìm…',
    teamOfRecord: 'Tổ đang giữ Vụ việc',
    noTeam: 'Vụ việc chưa giao tổ',
    noOfficer: 'Vụ việc chưa phân công điều tra viên',
    required: 'Bắt buộc nhập ô này.',
    requiredReason: 'Chọn ít nhất một lý do.',
    save: 'Lưu',
    saving: 'Đang lưu…',
    cancel: 'Huỷ',
    close: 'Đóng',
    done: (code: string) => `Đã tạm đình chỉ, mã sổ ${code}`,
    openEntry: (code: string) => `Mở bản ghi ${code}`,
    entryCode: (code: string) => `Mã bản ghi: ${code}`,
    discardConfirm: 'Bỏ nội dung đã nhập? Đóng hộp thoại bây giờ thì các ô vừa nhập bị mất, chưa có gì được ghi.',
    reload: 'Tải lại',
    reloadFailed: 'Không tải lại được thông tin Vụ việc. Nội dung đã nhập còn nguyên: bấm Tải lại để thử lần nữa.',
    noLongerSuspendable: (status: string) =>
      `Vụ việc nay ở trạng thái ${status} nên không tạm đình chỉ được nữa.`,
    outOfReachNow: 'Vụ việc nay không còn trong phạm vi bạn được ghi nên không tạm đình chỉ được.',
    awaitingReceipt: 'Vụ việc đang chờ đơn vị nhận xác nhận nên chưa tạm đình chỉ được.',
    notReceived: 'Vụ việc chưa được đơn vị nhận xử lý nên chưa tạm đình chỉ được.',
  },

  /** S-06: "Phục hồi" of an entry linked to an incident (L5, AC-32, AC-37, AC-38). */
  restore: {
    title: 'Phục hồi',
    loading: 'Đang tải thông tin Vụ việc…',
    loadFailed: 'Không tải được thông tin Vụ việc nên chưa phục hồi được. Chưa có gì được ghi.',
    retry: 'Thử lại',
    willReturn: (code: string, status: string) => `Hồ sơ ${code} sẽ trở về trạng thái ${status}.`,
    unknownBefore: (code: string) =>
      `Không rõ trạng thái của hồ sơ ${code} trước khi tạm đình chỉ. Chọn trạng thái hồ sơ sẽ trở về.`,
    fields: {
      decisionNumber: 'Số QĐ phục hồi',
      decisionDate: 'Ngày QĐ phục hồi',
      basis: 'Căn cứ phục hồi',
      result: 'Kết quả phục hồi',
      target: 'Trạng thái trở về',
    },
    results: {
      QUYET_DINH_KHOI_TO: 'Quyết định khởi tố vụ án hình sự',
      QUYET_DINH_KHONG_KHOI_TO: 'Quyết định không khởi tố vụ án hình sự',
      TAM_DINH_CHI_LAI: 'Tạm đình chỉ lại',
      DANG_XAC_MINH: 'Đang xác minh',
      CHUYEN_CO_QUAN_KHAC: 'Chuyển cơ quan khác',
    } satisfies Record<KetQuaPhucHoiVuViec, string>,
    /** The result of restoring a case (`KetQuaPhucHoiVuAn`), when an entry with no record is restored through a new case. */
    caseResults: {
      KET_LUAN_DE_NGHI_TRUY_TO: 'Kết luận điều tra, đề nghị truy tố',
      DINH_CHI_DIEU_TRA: 'Đình chỉ điều tra',
      TAM_DINH_CHI_LAI: 'Tạm đình chỉ lại',
      DANG_DIEU_TRA_XAC_MINH: 'Đang điều tra, xác minh',
      CHUYEN_CO_QUAN_DIEU_TRA_KHAC: 'Chuyển cơ quan điều tra khác',
    } satisfies Record<KetQuaPhucHoiVuAn, string>,
    pick: 'Gõ để tìm…',
    required: 'Bắt buộc nhập ô này.',
    requiredTarget: 'Chọn trạng thái hồ sơ sẽ trở về.',
    dateInFuture: 'Ngày quyết định phục hồi không được sau hôm nay.',
    dateBeforeSuspension: (date: string) =>
      `Ngày quyết định phục hồi không được trước ngày quyết định tạm đình chỉ ${date}.`,
    /** An entry of the discontinuation register: the day that bounds it is the discontinuation's. */
    dateBeforeDiscontinuation: (date: string) =>
      `Ngày quyết định phục hồi không được trước ngày quyết định đình chỉ ${date}.`,
    confirm: 'Xác nhận phục hồi',
    saving: 'Đang phục hồi…',
    cancel: 'Huỷ',
    close: 'Đóng',
    reload: 'Tải lại bản ghi',
    reloadFailed: 'Không tải lại được bản ghi. Nội dung đã nhập còn nguyên: bấm Tải lại bản ghi để thử lần nữa.',
    noLongerRestorable:
      'Bản ghi đã thay đổi nên không phục hồi được nữa. Nội dung đã nhập còn ở đây để chép lại.',
    done: (code: string, status: string) => `Đã phục hồi, hồ sơ ${code} trở về trạng thái ${status}.`,
    openRecord: (code: string) => `Mở hồ sơ ${code}`,
    limitationExpired: 'Đã hết thời hiệu; muốn phục hồi phải có người có quyền sửa thời hiệu (kèm lý do) trước',
    /** The record left Tạm đình chỉ by another door (SPEC L5): its status now, and who can close the entry. */
    recordNotSuspended: (status: string) =>
      `Hồ sơ gốc đang ở trạng thái ${status}, không còn Tạm đình chỉ nên không phục hồi được. Nhờ quản trị viên đóng bản ghi này bằng "Đóng do đối soát".`,
  },

  /**
   * AC-28: "Tạm đình chỉ", "Đình chỉ" and their restoration for a case the governed workflow has not taken over, from the
   * case screen. The decision is typed here every time: nothing of an earlier decision is filled in.
   */
  stayCase: {
    titles: {
      suspend: 'Tạm đình chỉ Vụ án',
      discontinue: 'Đình chỉ Vụ án',
      restore: 'Phục hồi điều tra Vụ án',
      restoreAndSuspend: 'Phục hồi rồi tạm đình chỉ Vụ án',
    },
    actions: {
      suspend: 'Tạm đình chỉ',
      discontinue: 'Đình chỉ',
      restore: 'Phục hồi',
    },
    loading: 'Đang tải thông tin Vụ án…',
    loadFailed: 'Không tải được thông tin Vụ án nên chưa mở được hộp thoại. Chưa có gì được ghi.',
    retry: 'Thử lại',
    willBecome: (code: string, status: string) => `Hồ sơ ${code} sẽ chuyển sang trạng thái ${status}.`,
    movesToDiscontinuation:
      'Bản ghi đang hiệu lực ở Sổ tạm đình chỉ sẽ kết thúc "Chuyển đình chỉ" và Sổ đình chỉ mở bản ghi nối tiếp.',
    sections: {
      decision: 'Quyết định',
      restoration: 'Quyết định phục hồi',
    },
    fields: {
      decisionNumber: 'Số quyết định',
      decisionDate: 'Ngày quyết định',
      reasons: 'Lý do tạm đình chỉ',
      basis: 'Căn cứ',
      discontinueBasis: 'Căn cứ đình chỉ',
      restoreNumber: 'Số QĐ phục hồi',
      restoreDate: 'Ngày QĐ phục hồi',
      restoreBasis: 'Căn cứ phục hồi',
      restoreResult: 'Kết quả phục hồi',
    },
    emptyHint: 'Nhập quyết định của lần này. Số, ngày và căn cứ của lần trước không được điền sẵn.',
    registerHint: 'Các ô này được ghi vào bản ghi của sổ ngay khi lưu. Để trống thì sổ dùng mặc định theo hồ sơ.',
    registerHintMove:
      'Các ô này được ghi vào bản ghi của Sổ đình chỉ ngay khi lưu. Để trống đơn vị lưu giữ, cán bộ quản lý, tình trạng hồ sơ và bị can thì giữ theo bản ghi tạm đình chỉ.',
    pick: 'Gõ để tìm…',
    required: 'Bắt buộc nhập ô này.',
    requiredReason: 'Chọn ít nhất một lý do.',
    discontinueDateBeforeSuspension: (date: string) =>
      `Ngày quyết định đình chỉ không được trước ngày quyết định tạm đình chỉ ${date}.`,
    restoreDateInFuture: 'Ngày quyết định phục hồi không được sau hôm nay.',
    restoreDateBeforeStay: (date: string) =>
      `Ngày quyết định phục hồi không được trước ngày quyết định ${date} đang được phục hồi.`,
    save: 'Lưu',
    saving: 'Đang lưu…',
    cancel: 'Huỷ',
    close: 'Đóng',
    reload: 'Tải lại',
    reloadFailed: 'Không tải lại được thông tin Vụ án. Nội dung đã nhập còn nguyên: bấm Tải lại để thử lần nữa.',
    changedMeanwhile: 'Vụ án đã thay đổi: có người khác vừa sửa. Bấm Tải lại; nội dung đã nhập còn nguyên.',
    noLongerNeeded: (status: string) =>
      `Vụ án nay ở trạng thái ${status} nên thao tác này không còn áp dụng. Nội dung đã nhập còn ở đây để chép lại.`,
    discardConfirm: 'Bỏ nội dung đã nhập? Đóng hộp thoại bây giờ thì các ô vừa nhập bị mất, chưa có gì được ghi.',
    doneSuspended: (code: string) => `Đã tạm đình chỉ, mã sổ ${code}.`,
    doneDiscontinued: (code: string) => `Đã đình chỉ, mã sổ ${code}.`,
    doneRestored: (code: string, status: string) => `Đã phục hồi, hồ sơ ${code} trở về trạng thái ${status}.`,
    doneRestoredEntry: (code: string) => `Bản ghi sổ ${code} đã phục hồi.`,
    doneWithoutEntry: (status: string) => `Đã chuyển Vụ án sang trạng thái ${status}.`,
    openEntry: (code: string) => `Mở bản ghi ${code}`,
    /** "Cập nhật tiến độ": a status that needs a decision is handed to the dialog, said before it is. */
    progressNeedsDecision:
      'Trạng thái này cần số, ngày quyết định và căn cứ. Bấm Tiếp tục để nhập quyết định; chưa có gì được ghi.',
    progressContinue: 'Tiếp tục',
    progressUnverified:
      'Chưa xác minh được Vụ án đã nhận quản trị hay chưa nên chưa đổi được trạng thái này. Tải lại trang rồi thử lại.',
  },

  /** S-11: "Ghi nhận hết thời hiệu" of an entry whose limitation has run out (L6, BR-12, AC-41 to AC-43, AC-90). */
  recogniseExpiry: {
    title: 'Ghi nhận hết thời hiệu',
    action: 'Ghi nhận hết thời hiệu',
    intro: (code: string) =>
      `Bản ghi ${code} đã hết thời hiệu. Nhập quyết định xác nhận hết thời hiệu để kết thúc bản ghi.`,
    introUncomputable: (code: string) =>
      `Chưa tính được ngày hết thời hiệu của bản ghi ${code} (thiếu phân loại tội phạm hoặc ngày xảy ra). Nhập lý do để vẫn ghi nhận hết thời hiệu.`,
    fields: {
      decisionNumber: 'Số quyết định',
      decisionDate: 'Ngày quyết định',
      result: 'Kết quả',
      reason: 'Lý do, căn cứ',
    },
    results: {
      TDC_HET_THOI_HIEU: 'Tạm đình chỉ hết thời hiệu',
      TDC_HTH_KHONG_KT: 'Tạm đình chỉ hết thời hiệu, không khởi tố',
    },
    pick: 'Gõ để tìm…',
    required: 'Bắt buộc nhập ô này.',
    dateInFuture: 'Ngày quyết định không được sau hôm nay.',
    dateBeforeSuspension: (date: string) => `Ngày quyết định không được trước ngày quyết định tạm đình chỉ ${date}.`,
    confirm: 'Ghi nhận',
    saving: 'Đang ghi nhận…',
    cancel: 'Huỷ',
    close: 'Đóng',
    reload: 'Tải lại bản ghi',
    discardConfirm: 'Bỏ nội dung đã nhập? Đóng hộp thoại bây giờ thì các ô vừa nhập bị mất, chưa có gì được ghi.',
    notReached: (day: string) => `Bản ghi còn thời hiệu đến hết ngày ${day} nên chưa ghi nhận hết thời hiệu được.`,
    doneIncident: (code: string, status: string) =>
      `Đã ghi nhận hết thời hiệu, bản ghi ${code} kết thúc; Vụ việc chuyển sang trạng thái ${status}.`,
    doneCase: (code: string, next: string) =>
      `Đã ghi nhận hết thời hiệu, bản ghi ${code} kết thúc; Vụ án chuyển sang Đình chỉ, bản ghi nối tiếp ${next} ở Sổ đình chỉ.`,
    doneEntry: (code: string) => `Đã ghi nhận hết thời hiệu, bản ghi ${code} kết thúc.`,
    doneDrafted: (name: string) =>
      `Đã soạn hành động "${name}" từ nội dung vừa nhập. Mở hành động để kiểm tra, bổ sung rồi trình thẩm định.`,
    openIncident: 'Mở Vụ việc',
    openContinuation: (code: string) => `Mở bản ghi ${code}`,
    openAction: 'Mở hành động pháp lý',
  },

  /** What waits on the case of an entry, and the step after the expiry is confirmed (AC-35, AC-43, AC-98). */
  pending: {
    label: (name: string) => `Đang chờ duyệt: ${name}`,
    openAction: 'Mở hành động',
    /** By code of the legal actions that put the label on an entry (`stay-pending-action.ts`). */
    actionNames: {
      RESTORE_SUSPENDED: 'Phục hồi vụ án từ vụ án tạm đình chỉ',
      RESTORE_DISCONTINUED: 'Phục hồi vụ án từ vụ án đình chỉ',
      DISCONTINUE_SUSPENDED: 'Đình chỉ vụ án tạm đình chỉ (căn cứ khác thời hiệu)',
      DISCONTINUE_EXPIRED: 'Ra QĐ đình chỉ đối với vụ án tạm đình chỉ hết thời hiệu',
      REVIEW_EXPIRY: 'Vụ án tạm đình chỉ hết thời hiệu',
      // The actions that will open an entry: the label is on the case only, as long as there is no entry yet.
      SUSPEND_INITIAL: 'Tạm đình chỉ điều tra vụ án',
      SUSPEND_RESTORED: 'Tạm đình chỉ đối với vụ án phục hồi',
      SUSPEND_REINVESTIGATION: 'Tạm đình chỉ vụ án đối với án điều tra lại',
      DISCONTINUE_INITIAL: 'Đình chỉ điều tra vụ án',
      DISCONTINUE_RESTORED: 'Đình chỉ vụ án đối với vụ án phục hồi',
      DISCONTINUE_REINVESTIGATION: 'Đình chỉ vụ án đối với án điều tra lại',
    } as Record<string, string>,
    expiryConfirmed: 'Đã xác nhận hết thời hiệu',
    expiryConfirmedNext:
      'Bước tiếp theo: tại Vụ án, trình hành động "Ra QĐ đình chỉ đối với vụ án tạm đình chỉ hết thời hiệu" để chuyển sang Sổ đình chỉ.',
  },

  /** The register takes a record that exists already, named after the kind of the tab (AC-29). */
  addFromRecord: {
    action: { INCIDENT: 'Thêm từ Vụ việc', CASE: 'Thêm từ Vụ án' },
    hint: {
      INCIDENT: 'Tìm Vụ việc có thể tạm đình chỉ: chưa có bản ghi đang hiệu lực trong sổ và nằm trong phạm vi bạn được sửa.',
      CASE: 'Tìm Vụ án có thể tạm đình chỉ: chưa có bản ghi đang hiệu lực trong sổ và nằm trong phạm vi bạn được sửa.',
    },
    searchLabel: 'Mã hoặc tên hồ sơ',
    searchPlaceholder: 'Gõ để tìm…',
    loading: 'Đang tìm…',
    typeToSearch: 'Gõ mã hoặc tên để tìm hồ sơ.',
    empty: 'Không có hồ sơ nào có thể đưa vào sổ khớp với từ khoá này.',
    loadFailed: 'Không tìm được hồ sơ. Chưa có gì được ghi.',
    retry: 'Thử lại',
    restricted: 'Không được xem',
    choose: 'Chọn',
    governed: 'Vụ án đã nhận quản trị: mở hành động pháp lý để tạm đình chỉ.',
    close: 'Đóng',
    pick: (code: string) => `Chọn hồ sơ ${code}`,
  },

  /**
   * "Gắn hồ sơ gốc" and "Gộp" (L8, S-09, BR-16, AC-18, AC-67, AC-68): the dialog that gives an entry with no record a
   * record, or merges it into the entry in force of a record that has one.
   */
  attachRecord: {
    action: 'Gắn hồ sơ gốc',
    title: 'Gắn hồ sơ gốc',
    hint: {
      INCIDENT: 'Tìm Vụ việc để gắn bản ghi này vào, theo mã hoặc tên.',
      CASE: 'Tìm Vụ án để gắn bản ghi này vào, theo mã hoặc tên.',
    },
    searchLabel: 'Mã hoặc tên hồ sơ',
    searchPlaceholder: 'Gõ để tìm…',
    loading: 'Đang tìm…',
    typeToSearch: 'Gõ mã hoặc tên để tìm hồ sơ.',
    kinds: { INCIDENT: 'Vụ việc', CASE: 'Vụ án' },
    registerStatus: { SUSPENSION: 'Tạm đình chỉ', DISCONTINUATION: 'Đình chỉ' },
    /** Said when no record fits: the conditions, so that the person knows what to change. */
    empty: (kind: string, status: string) =>
      `Không có ${kind} nào nhận được bản ghi này. ${kind} phải ở trạng thái ${status}, nằm trong phạm vi bạn được sửa, chưa giao cho tổ khác và đã được nhận.`,
    loadFailed: 'Không tìm được hồ sơ. Chưa có gì được ghi.',
    retry: 'Thử lại',
    choose: 'Chọn',
    pick: (code: string) => `Chọn hồ sơ ${code}`,
    hasEntry: (code: string) => `Đã có bản ghi ${code} đang hiệu lực: bản ghi này sẽ được gộp vào đó.`,
    noEntry: 'Chưa có bản ghi nào đang hiệu lực: bản ghi này sẽ được gắn vào hồ sơ.',
    back: 'Chọn hồ sơ khác',
    close: 'Đóng',
    cancel: 'Huỷ',
    reload: 'Tải lại bản ghi',
    reloadFailed: 'Không tải lại được bản ghi. Bấm Tải lại bản ghi để thử lần nữa.',
    attachSentence: (entry: string, record: string) =>
      `Gắn bản ghi ${entry} vào hồ sơ ${record}. Thời hạn tính thời hiệu của hồ sơ sẽ theo bản ghi này.`,
    confirmAttach: 'Gắn vào hồ sơ',
    attaching: 'Đang gắn…',
    attached: (entry: string, record: string) => `Đã gắn bản ghi ${entry} vào hồ sơ ${record}.`,
    merged: (entry: string, target: string) => `Đã gộp bản ghi ${entry} vào bản ghi ${target}.`,
    openEntry: (code: string) => `Mở bản ghi ${code}`,
    openRecord: (code: string) => `Mở hồ sơ ${code}`,
    compare: {
      loading: 'Đang so sánh hai bản ghi…',
      failed: 'Không so sánh được hai bản ghi. Chưa có gì được ghi.',
      intro: (entry: string, target: string, record: string) =>
        `Bản ghi ${entry} sẽ được gộp vào bản ghi ${target} của hồ sơ ${record}: ô nào ${target} còn trống thì nhận giá trị của ${entry}, ô đã có giá trị được giữ nguyên.`,
      caption: 'So sánh từng ô của hai bản ghi',
      columns: { field: 'Ô', source: 'Bản ghi này', target: 'Bản ghi của hồ sơ', outcome: 'Khi gộp' },
      outcomes: {
        FILL: 'Lấy giá trị của bản ghi này',
        SAME: 'Giống nhau',
        KEEP: 'Giữ giá trị của hồ sơ',
        EMPTY: 'Cùng để trống',
        HIDDEN: 'Bạn không được xem ô này: không đụng tới',
        GOVERNED: 'Do hành động pháp lý của Vụ án quyết định: không đụng tới',
      },
      empty: '—',
      restricted: 'Không được xem',
      chosen: 'Đã chọn',
      accusedTitle: 'Bị can của bản ghi này',
      accusedAdded: 'sẽ được thêm',
      accusedDuplicate: 'đã có, không thêm lại',
      accusedNone: 'Bản ghi này chưa có bị can.',
      confirm: 'Gộp bản ghi',
      merging: 'Đang gộp…',
    },
  },

  /** "Phục hồi" of an entry that has no record (BR-17, AC-38, AC-39): the person says where the record comes from. */
  restoreUnattached: {
    intro: 'Bản ghi này chưa có hồ sơ gốc. Chọn cách có hồ sơ để phục hồi.',
    choiceLabel: 'Cách có hồ sơ gốc',
    createNew: 'Tạo hồ sơ mới từ bản ghi này',
    attachExisting: 'Gắn hồ sơ có sẵn',
    createNewHint: {
      INCIDENT: 'Tạo Vụ việc mới từ nội dung bản ghi, rồi phục hồi về trạng thái Đang xác minh.',
      CASE: 'Tạo Vụ án mới từ nội dung bản ghi, rồi phục hồi điều tra Vụ án.',
    },
    attachExistingHint: 'Chọn Vụ việc hoặc Vụ án có sẵn để gắn bản ghi vào; sau khi gắn thì phục hồi như thường.',
    requiredChoice: 'Chọn cách có hồ sơ gốc.',
    noChoice: 'Bạn không có quyền tạo hồ sơ mới hay gắn hồ sơ có sẵn cho bản ghi này. Nhờ người có quyền xử lý.',
    confirmNew: 'Tạo hồ sơ và phục hồi',
    savingNew: 'Đang tạo hồ sơ và phục hồi…',
    confirmAttach: 'Chọn hồ sơ để gắn',
    doneNew: (record: string, status: string) => `Đã tạo hồ sơ ${record} và phục hồi, hồ sơ trở về trạng thái ${status}.`,
    doneNewCase: (record: string) => `Đã tạo Vụ án ${record} và phục hồi điều tra.`,
    doneNewDrafted: (record: string) =>
      `Đã tạo Vụ án ${record}. Việc phục hồi được soạn thành hành động pháp lý chờ duyệt.`,
  },

  /** AC-24, AC-27, AC-98: the cells of the register on the form of the legal actions that open or move an entry. */
  registerGroup: {
    title: 'Thông tin ghi vào sổ',
    hint: 'Các ô này đi cùng hành động và được ghi vào bản ghi của sổ khi hành động được thực hiện. Để trống thì sổ dùng mặc định theo hồ sơ.',
    fields: {
      severity: 'Phân loại tội phạm',
      occurredOn: 'Ngày xảy ra',
      custodyTeam: 'Đơn vị lưu giữ',
      custodyOfficer: 'Cán bộ quản lý',
      fileStatus: 'Tình trạng hồ sơ',
      reasons: 'Lý do tạm đình chỉ',
    },
    severityNone: 'Chưa phân loại',
    pick: 'Gõ để tìm…',
    choicesFailed: 'Không tải được danh sách đơn vị và cán bộ của sổ. Để trống thì sổ dùng đơn vị và cán bộ mặc định.',
    accused: {
      title: 'Bị can',
      hint: 'Chọn trong các bị can của Vụ án; thêm số và ngày quyết định riêng của từng người nếu có.',
      add: 'Thêm bị can',
      remove: 'Gỡ',
      subject: 'Bị can',
      noSubjects: 'Vụ án chưa có bị can nào để chọn.',
      subjectsFailed: 'Không tải được danh sách bị can của Vụ án.',
      none: 'Chưa chọn bị can nào.',
      prosecutionNumber: 'Số QĐ khởi tố bị can',
      prosecutionDate: 'Ngày QĐ khởi tố bị can',
      stayNumber: 'Số QĐ của bị can',
      stayDate: 'Ngày QĐ của bị can',
      birthYear: (year: number) => `sinh ${year}`,
    },
  },

  /** The register's own strip on the screens of a case (BR-39). */
  caseLink: {
    suspended: (code: string) => `Đang trong Sổ tạm đình chỉ, bản ghi ${code}`,
    discontinued: (code: string) => `Đang trong Sổ đình chỉ, bản ghi ${code}`,
    /** The latest entry of a case that is in no register now (an action just ended it). */
    latest: (code: string, status: string) => `Bản ghi sổ gần nhất ${code} (${status})`,
    loadFailed: 'Không tải được liên kết tới sổ. Dữ liệu Vụ án không bị ảnh hưởng.',
    openFromRegister: 'Mở từ sổ: hành động đã được soạn sẵn từ bản ghi, kiểm tra lại các ô rồi trình thẩm định.',
    openExisting: (code: string) => `Mở bản ghi ${code}`,
  },

  /** S-12: the block of the register settings in "Cài đặt hệ thống" (AC-55). */
  settings: {
    title: 'Sổ tạm đình chỉ / Sổ đình chỉ',
    description:
      'Số năm thời hiệu, ngưỡng cảnh báo và các kỳ của sổ. Lưu xong có hiệu lực ngay. Thời hạn giải quyết sau khi phục hồi lấy từ Quy tắc thời hạn, không đặt ở đây.',
    groups: {
      years: 'Số năm thời hiệu theo phân loại tội phạm',
      thresholds: 'Ngưỡng cảnh báo (còn bao nhiêu tháng thời hiệu)',
      periods: 'Kỳ rà soát và nhắc việc',
    },
    fields: {
      NAM_THOI_HIEU_IT_NGHIEM_TRONG: 'Ít nghiêm trọng',
      NAM_THOI_HIEU_NGHIEM_TRONG: 'Nghiêm trọng',
      NAM_THOI_HIEU_RAT_NGHIEM_TRONG: 'Rất nghiêm trọng',
      NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG: 'Đặc biệt nghiêm trọng',
      CANH_BAO_THOI_HIEU_XANH_THANG: 'Xanh',
      CANH_BAO_THOI_HIEU_VANG_THANG: 'Vàng',
      CANH_BAO_THOI_HIEU_DO_THANG: 'Đỏ',
      KY_RA_SOAT_THANG: 'Kỳ rà soát',
      NHAC_LAI_HET_THOI_HIEU_NGAY: 'Nhắc lại bản ghi đã hết thời hiệu sau',
      HAN_HUY_PHUC_HOI_NGAY: 'Thời hạn còn huỷ được một lần phục hồi',
    } as Record<string, string>,
    units: { years: 'năm', months: 'tháng', days: 'ngày' },
    thresholdsHint: 'Ba ngưỡng phải giảm dần: Xanh lớn hơn Vàng, Vàng lớn hơn Đỏ.',
    loading: 'Đang tải cài đặt của sổ…',
    loadFailed: 'Không tải được cài đặt của sổ. Giá trị đang lưu không bị ảnh hưởng.',
    retry: 'Thử lại',
    save: 'Lưu cài đặt sổ',
    checking: 'Đang tính số bản ghi bị ảnh hưởng…',
    saving: 'Đang lưu…',
    noChange: 'Chưa có giá trị nào thay đổi nên không có gì để lưu.',
    checkErrors: 'Chưa lưu được. Sửa các ô có báo lỗi.',
    impactTitle: 'Xác nhận thay đổi cài đặt',
    levelChanges: (count: string) => `${count} bản ghi đang hiệu lực của Sổ tạm đình chỉ sẽ đổi mức cảnh báo.`,
    dateChanges: (count: string) => `${count} bản ghi tự tính sẽ được tính lại ngày hết thời hiệu.`,
    confirm: 'Lưu thay đổi',
    back: 'Quay lại sửa',
    saved: 'Đã lưu',
    recomputed: (count: string) => `Đã tính lại ngày hết thời hiệu của ${count} bản ghi.`,
  },

  /** The link from a record to its entry (BR-39): shown only to a reader of the register, with the switch on. */
  recordLink: {
    suspended: (code: string) => `Đang tạm đình chỉ, bản ghi sổ ${code}`,
    ended: (code: string, status: string) => `Bản ghi sổ tạm đình chỉ ${code}: ${status}`,
    loadFailed: 'Không tải được liên kết tới Sổ tạm đình chỉ. Dữ liệu Vụ việc không bị ảnh hưởng.',
  },

  /** The bells of the register in the notification dropdown (AC-51, AC-104). */
  alerts: {
    typeLabels: {
      STAY_ALERT_LEVEL: 'Cảnh báo thời hiệu',
      STAY_ALERT_DIGEST: 'Tổng hợp cảnh báo thời hiệu',
    },
    /** Said in place of the page when the person can no longer open the register the bell points to. */
    noAccess: 'Bạn không còn quyền xem Sổ tạm đình chỉ nên không mở được thông báo này.',
    /** On the screen of notification preferences: the bells of the register are not a choice (AC-124). */
    alwaysOn: 'Cảnh báo thời hiệu của Sổ tạm đình chỉ luôn được gửi tới người phụ trách và không tắt được (hạn pháp lý).',
  },
};
