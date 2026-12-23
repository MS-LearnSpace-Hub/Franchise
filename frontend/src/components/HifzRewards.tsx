import React, { useEffect, useMemo, useRef, useState } from "react";
import { Award, ChevronRight, Download, Pencil, Trash2, Users, WalletCards } from "lucide-react";
import * as XLSX from "xlsx";
import api from "../api";
import { useAuth } from "../contexts/AuthContext";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  LoadingState,
  Modal,
  PageHeader,
  SearchInput,
  Tabs,
  confirmDialog,
  notify,
} from "../ui";

interface RewardRule {
  id: number;
  para_number: string | number;
  days_limit: number;
  excellent_amount: number;
  very_good_amount: number;
  good_amount: number;
}

interface RewardRuleForm {
  para_number: string;
  days_limit: string;
  excellent_amount: string;
  very_good_amount: string;
  good_amount: string;
}

interface ClassOption {
  id: number;
  class_name: string;
}

interface StudentOption {
  student_id: number;
  admission_no: string;
  student_name: string;
  class_name: string;
  section: string;
  roll_number: number | string | null;
  branch?: string;
  category?: string;
}

interface StudentReward {
  id: number;
  student_id: number;
  reward_rule_id?: number;
  academic_year?: string;
  student_name: string;
  admission_no: string;
  roll_number: number | string | null;
  branch: string;
  class_name: string;
  section: string;
  para_number: string | number;
  no_of_days: number;
  performance_type: string;
  days_limit: number;
  is_eligible: boolean;
  reward_amount: number;
  completed_date: string | null;
}

interface StudentRewardSummary {
  student_id: number;
  student_name: string;
  admission_no: string;
  branch: string;
  class_name: string;
  section: string;
  prizes_won: number;
  reward_amount: number;
}

interface ParaLimitSummary {
  para_number: string | number;
  days_limit: number;
  entries: number;
  winners: number;
  reward_amount: number;
}

type HifzRewardsTab = "dashboard" | "entry" | "settings";

const PERM_REWARDS = "academics.hifz.rewards";
const PERM_REWARD_SETTINGS = "academics.hifz.reward-settings";
const REWARD_FORM_ID = "hifz-student-reward-form";

const emptyRule: RewardRuleForm = {
  para_number: "",
  days_limit: "",
  excellent_amount: "",
  very_good_amount: "",
  good_amount: "",
};

const todayIso = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
};

const money = (value: number) => `₹${Number(value || 0).toFixed(2)}`;

const errorText = (error: any, fallback: string) =>
  error?.response?.data?.message || fallback;

const HifzRewards: React.FC = () => {
  const { hasPermission } = useAuth();
  const canViewRewards = hasPermission(PERM_REWARDS, "read");
  const canWriteRewards = hasPermission(PERM_REWARDS, "write");
  const canDeleteRewards = hasPermission(PERM_REWARDS, "delete");
  const canViewSettings = hasPermission(PERM_REWARD_SETTINGS, "read");
  const canWriteSettings = hasPermission(PERM_REWARD_SETTINGS, "write");
  const canDeleteSettings = hasPermission(PERM_REWARD_SETTINGS, "delete");

  const academicYear = localStorage.getItem("academicYear") || "";

  const tabs = useMemo(() => {
    const items: { id: HifzRewardsTab; label: string }[] = [];
    if (canViewRewards) {
      items.push({ id: "dashboard", label: "Reward Dashboard" });
      items.push({ id: "entry", label: "Student Reward Entry" });
    }
    if (canViewSettings) {
      items.push({ id: "settings", label: "Hifz Reward Settings" });
    }
    return items;
  }, [canViewRewards, canViewSettings]);

  const [activeTab, setActiveTab] = useState<HifzRewardsTab>(
    canViewRewards ? "dashboard" : "settings"
  );

  const [rules, setRules] = useState<RewardRule[]>([]);
  const [form, setForm] = useState<RewardRuleForm>(emptyRule);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loadingRules, setLoadingRules] = useState(true);
  const [savingRule, setSavingRule] = useState(false);

  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [selectedClass, setSelectedClass] = useState("");
  const [sections, setSections] = useState<string[]>([]);
  const [selectedSection, setSelectedSection] = useState("");
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [selectedPara, setSelectedPara] = useState("");
  const [selectedRuleId, setSelectedRuleId] = useState("");
  const [daysTaken, setDaysTaken] = useState("");
  const [performance, setPerformance] = useState("Excellent");
  const [completedDate, setCompletedDate] = useState(todayIso);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [savingReward, setSavingReward] = useState(false);
  const [editingStudentRewardId, setEditingStudentRewardId] = useState<number | null>(null);
  const [deletingRewardId, setDeletingRewardId] = useState<number | null>(null);

  const [studentRewards, setStudentRewards] = useState<StudentReward[]>([]);
  const [loadingReport, setLoadingReport] = useState(true);
  const [reportMessage, setReportMessage] = useState("");
  const studentRequestId = useRef(0);

  const loadRules = async () => {
    if (!canViewRewards && !canViewSettings) {
      setLoadingRules(false);
      return;
    }
    try {
      setLoadingRules(true);
      const response = await api.get("/hifz/rewards");
      setRules(response.data.rewards || []);
    } catch (error: any) {
      notify.error(errorText(error, "Unable to load reward settings."));
    } finally {
      setLoadingRules(false);
    }
  };

  const loadStudentRewards = async () => {
    if (!canViewRewards) {
      setLoadingReport(false);
      return;
    }
    try {
      setLoadingReport(true);
      setReportMessage("");
      const params: Record<string, string> = {};
      if (selectedClass) params.class_name = selectedClass;
      if (selectedSection) params.section = selectedSection;

      const response = await api.get("/hifz/student-rewards", { params });
      setStudentRewards(response.data.rewards || []);
    } catch (error: any) {
      setReportMessage(errorText(error, "Unable to load student reward records."));
    } finally {
      setLoadingReport(false);
    }
  };

  useEffect(() => {
    loadRules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Classes: same endpoint the other screens use; the backend limits the list
  // to the branches the user may access.
  useEffect(() => {
    if (!canViewRewards) return;
    api
      .get("/classes", { params: academicYear ? { academic_year: academicYear } : {} })
      .then((response) => setClasses(response.data.classes || []))
      .catch((error: any) => {
        setClasses([]);
        notify.error(errorText(error, "Unable to load classes."));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setSelectedSection("");
    setStudents([]);
    setSelectedStudentId("");
    if (!selectedClass) {
      studentRequestId.current += 1;
      setSections([]);
      return;
    }

    const params: Record<string, string> = { class: selectedClass };
    if (academicYear) params.academic_year = academicYear;
    api
      .get("/sections", { params })
      .then((response) => setSections(response.data.sections || []))
      .catch((error: any) => {
        setSections([]);
        notify.error(errorText(error, "Unable to load sections."));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClass]);

  useEffect(() => {
    loadStudentRewards();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClass, selectedSection]);

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [event.target.name]: event.target.value });
  };

  const resetForm = () => {
    setForm(emptyRule);
    setEditingId(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingRule(true);
    try {
      if (editingId) {
        await api.put(`/hifz/rewards/${editingId}`, form);
        notify.success("Reward settings updated successfully.");
      } else {
        await api.post("/hifz/rewards", form);
        notify.success("Reward settings created successfully.");
      }
      resetForm();
      await loadRules();
    } catch (error: any) {
      notify.error(errorText(error, "Unable to save settings."));
    } finally {
      setSavingRule(false);
    }
  };

  const editRule = (rule: RewardRule) => {
    setEditingId(rule.id);
    setForm({
      para_number: String(rule.para_number),
      days_limit: String(rule.days_limit),
      excellent_amount: String(rule.excellent_amount),
      very_good_amount: String(rule.very_good_amount),
      good_amount: String(rule.good_amount),
    });
  };

  const deleteRule = async (rule: RewardRule) => {
    const confirmed = await confirmDialog(
      `Delete the reward setting for Para ${rule.para_number} (${rule.days_limit}-day limit)?`,
      { title: "Delete reward setting", confirmLabel: "Delete", tone: "danger" }
    );
    if (!confirmed) return;
    try {
      await api.delete(`/hifz/rewards/${rule.id}`);
      if (editingId === rule.id) resetForm();
      notify.success("Reward settings deleted successfully.");
      await loadRules();
    } catch (error: any) {
      notify.error(errorText(error, "Unable to delete settings."));
    }
  };

  const loadStudents = async (searchTerm = "") => {
    const trimmedSearch = searchTerm.trim();
    const hasClassAndSection = Boolean(selectedClass && selectedSection);
    if (!hasClassAndSection && !trimmedSearch) {
      setStudents([]);
      return;
    }

    const requestId = ++studentRequestId.current;
    setLoadingStudents(true);
    try {
      const params: Record<string, string> = {};
      if (selectedClass) params.class_name = selectedClass;
      if (selectedSection) params.section = selectedSection;
      if (!hasClassAndSection && trimmedSearch) params.search = trimmedSearch;

      const response = await api.get("/hifz/students", { params });
      if (requestId !== studentRequestId.current) return;
      const rows: StudentOption[] = Array.isArray(response.data) ? response.data : [];
      setStudents(rows);
      setSelectedStudentId((current) =>
        rows.some((student) => String(student.student_id) === current) ? current : ""
      );
    } catch (error: any) {
      if (requestId !== studentRequestId.current) return;
      setStudents([]);
      notify.error(errorText(error, "Unable to load students."));
    } finally {
      if (requestId === studentRequestId.current) setLoadingStudents(false);
    }
  };

  useEffect(() => {
    if (!canViewRewards) return;
    const trimmedSearch = studentSearch.trim();
    if (selectedClass && selectedSection) {
      loadStudents();
      return;
    }
    if (trimmedSearch) {
      const timer = window.setTimeout(() => {
        loadStudents(trimmedSearch);
      }, 250);
      return () => window.clearTimeout(timer);
    }
    studentRequestId.current += 1;
    setStudents([]);
    setLoadingStudents(false);
    setSelectedStudentId("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClass, selectedSection, studentSearch]);

  const paraRules = useMemo(
    () => rules.filter((rule) => String(rule.para_number) === selectedPara),
    [rules, selectedPara]
  );
  const selectedRule = paraRules.find((rule) => String(rule.id) === selectedRuleId);
  const paraOptions = useMemo(
    () =>
      Array.from(new Set(rules.map((rule) => String(rule.para_number)))).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true })
      ),
    [rules]
  );

  const resetRewardForm = () => {
    setEditingStudentRewardId(null);
    setSelectedPara("");
    setSelectedRuleId("");
    setDaysTaken("");
    setPerformance("Excellent");
    setCompletedDate(todayIso());
  };

  const saveStudentReward = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedStudentId || !selectedPara || !selectedRuleId || !daysTaken) {
      notify.warning("Select a student, Para, day-limit category, and days taken.");
      return;
    }

    setSavingReward(true);
    try {
      const payload: Record<string, string | number> = {
        student_id: Number(selectedStudentId),
        para_number: selectedPara,
        reward_rule_id: Number(selectedRuleId),
        no_of_days: Number(daysTaken),
        performance_type: performance,
      };
      if (completedDate) payload.completed_date = completedDate;

      const response = editingStudentRewardId
        ? await api.put(`/hifz/student-rewards/${editingStudentRewardId}`, payload)
        : await api.post("/hifz/student-rewards", payload);
      const reward = response.data.reward as StudentReward;
      const text = `${response.data.message} Reward amount: ${money(reward.reward_amount)}.`;
      if (reward.is_eligible) notify.success(text);
      else notify.warning(text);
      resetRewardForm();
      await loadStudentRewards();
    } catch (error: any) {
      notify.error(errorText(error, "Unable to save student reward."));
    } finally {
      setSavingReward(false);
    }
  };

  const startEditStudentReward = (reward: StudentReward) => {
    const matchedRule =
      rules.find((rule) => rule.id === reward.reward_rule_id) ||
      rules.find(
        (rule) =>
          String(rule.para_number) === String(reward.para_number) &&
          rule.days_limit === reward.days_limit
      );
    setEditingStudentRewardId(reward.id);
    setSelectedPara(String(reward.para_number));
    setSelectedRuleId(matchedRule ? String(matchedRule.id) : "");
    setDaysTaken(String(reward.no_of_days));
    setPerformance(reward.performance_type);
    setCompletedDate(reward.completed_date ? reward.completed_date.slice(0, 10) : todayIso());
  };

  const deleteStudentReward = async (reward: StudentReward) => {
    const confirmed = await confirmDialog(
      `Delete the Para ${reward.para_number} reward entry for ${reward.student_name}?`,
      { title: "Delete reward entry", confirmLabel: "Delete", tone: "danger" }
    );
    if (!confirmed) return;

    setDeletingRewardId(reward.id);
    try {
      const response = await api.delete(`/hifz/student-rewards/${reward.id}`);
      if (editingStudentRewardId === reward.id) resetRewardForm();
      notify.success(response.data.message || "Reward entry deleted.");
      await loadStudentRewards();
    } catch (error: any) {
      notify.error(errorText(error, "Unable to delete student reward."));
    } finally {
      setDeletingRewardId(null);
    }
  };

  const studentSummaries = useMemo(() => {
    const summary = new Map<number, StudentRewardSummary>();
    studentRewards.forEach((reward) => {
      const row = summary.get(reward.student_id) || {
        student_id: reward.student_id,
        student_name: reward.student_name,
        admission_no: reward.admission_no,
        branch: reward.branch,
        class_name: reward.class_name,
        section: reward.section,
        prizes_won: 0,
        reward_amount: 0,
      };
      if (reward.is_eligible) row.prizes_won += 1;
      row.reward_amount += reward.reward_amount;
      summary.set(reward.student_id, row);
    });
    return Array.from(summary.values()).sort(
      (a, b) => b.prizes_won - a.prizes_won || a.student_name.localeCompare(b.student_name)
    );
  }, [studentRewards]);

  const paraLimitSummaries = useMemo(() => {
    const summary = new Map<string, ParaLimitSummary>();
    studentRewards.forEach((reward) => {
      const key = `${reward.para_number}-${reward.days_limit}`;
      const row = summary.get(key) || {
        para_number: reward.para_number,
        days_limit: reward.days_limit,
        entries: 0,
        winners: 0,
        reward_amount: 0,
      };
      row.entries += 1;
      if (reward.is_eligible) row.winners += 1;
      row.reward_amount += reward.reward_amount;
      summary.set(key, row);
    });
    return Array.from(summary.values()).sort(
      (a, b) =>
        String(a.para_number).localeCompare(String(b.para_number), undefined, { numeric: true }) ||
        a.days_limit - b.days_limit
    );
  }, [studentRewards]);

  const totalPrizesWon = studentRewards.filter((reward) => reward.is_eligible).length;
  const totalRewardAmount = studentRewards.reduce(
    (total, reward) => total + reward.reward_amount,
    0
  );
  const filteredStudents = students.filter((student) => {
    const search = studentSearch.trim().toLowerCase();
    return (
      !search ||
      String(student.student_name || "").toLowerCase().includes(search) ||
      String(student.admission_no || "").toLowerCase().includes(search) ||
      String(student.roll_number ?? "").toLowerCase().includes(search)
    );
  });
  const selectedStudent: StudentOption | StudentReward | undefined =
    students.find((student) => String(student.student_id) === selectedStudentId) ||
    studentRewards.find((reward) => String(reward.student_id) === selectedStudentId);
  const selectedStudentRewards = studentRewards.filter(
    (reward) => String(reward.student_id) === selectedStudentId
  );
  const selectedStudentWins = selectedStudentRewards.filter((reward) => reward.is_eligible).length;
  const selectedStudentAmount = selectedStudentRewards.reduce(
    (total, reward) => total + reward.reward_amount,
    0
  );

  const openStudentDetails = (studentId: number) => {
    setSelectedStudentId(String(studentId));
    resetRewardForm();
  };

  const closeStudentDetails = () => {
    setSelectedStudentId("");
    resetRewardForm();
  };

  const exportReport = () => {
    const detailRows = studentRewards.map((reward) => ({
      Branch: reward.branch,
      Class: reward.class_name,
      Section: reward.section,
      "Admission No": reward.admission_no,
      Student: reward.student_name,
      "Roll No": reward.roll_number,
      Para: reward.para_number,
      "Day Limit": reward.days_limit,
      "Days Taken": reward.no_of_days,
      Performance: reward.performance_type,
      Eligible: reward.is_eligible ? "Yes" : "No",
      "Reward Amount": reward.reward_amount,
      Date: reward.completed_date,
    }));
    const studentRows = studentSummaries.map((student) => ({
      Branch: student.branch,
      Class: student.class_name,
      Section: student.section,
      "Admission No": student.admission_no,
      Student: student.student_name,
      "Prizes Won": student.prizes_won,
      "Total Reward Amount": student.reward_amount,
    }));
    const paraRows = paraLimitSummaries.map((summary) => ({
      Para: summary.para_number,
      "Day Limit": summary.days_limit,
      "Student Entries": summary.entries,
      "Students Won": summary.winners,
      "Total Reward Amount": summary.reward_amount,
    }));

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(detailRows), "Student Rewards");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(studentRows), "Student Summary");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(paraRows), "Para Limit Summary");
    XLSX.writeFile(workbook, "Hifz_Rewards_Report.xlsx");
  };

  const resultBadge = (eligible: boolean) => (
    <Badge tone={eligible ? "success" : "neutral"}>{eligible ? "Won" : "Not eligible"}</Badge>
  );

  const classSectionFilters = (idPrefix: string, allLabels: boolean) => (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <label className="label" htmlFor={`${idPrefix}-class`}>Class</label>
        <select
          id={`${idPrefix}-class`}
          className="select w-full"
          value={selectedClass}
          onChange={(event) => {
            setSelectedClass(event.target.value);
            setSelectedStudentId("");
          }}
          disabled={!classes.length}
        >
          <option value="">{allLabels ? "All Classes" : "Select class"}</option>
          {classes.map((classOption) => (
            <option key={classOption.id} value={classOption.class_name}>
              {classOption.class_name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor={`${idPrefix}-section`}>Section</label>
        <select
          id={`${idPrefix}-section`}
          className="select w-full"
          value={selectedSection}
          onChange={(event) => {
            setSelectedSection(event.target.value);
            setSelectedStudentId("");
          }}
          disabled={!sections.length}
        >
          <option value="">{allLabels ? "All Sections" : "Select section"}</option>
          {sections.map((section) => (
            <option key={section} value={section}>{section}</option>
          ))}
        </select>
      </div>
    </div>
  );

  const subtitle = (
    <>
      Enter student rewards by Para and day-limit category, then review and export results.
      {academicYear && <> Academic year <strong>{academicYear}</strong>.</>}
    </>
  );

  if (tabs.length === 0) {
    return (
      <div className="page">
        <PageHeader title="Hifz Rewards" icon={<Award className="h-5 w-5" />} />
        <EmptyState
          title="No access"
          description="You do not have permission to view Hifz rewards."
        />
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <div className="min-w-0 space-y-4">
        <PageHeader
          title="Hifz Rewards"
          subtitle={subtitle}
          icon={<Award className="h-5 w-5" />}
          actions={
            activeTab === "dashboard" ? (
              <Button
                variant="secondary"
                icon={<Download className="h-4 w-4" aria-hidden="true" />}
                onClick={exportReport}
                disabled={loadingReport || studentRewards.length === 0}
              >
                Export Excel
              </Button>
            ) : undefined
          }
        />

        <Tabs
          items={tabs}
          value={activeTab}
          ariaLabel="Hifz Rewards sections"
          onChange={(id) => {
            setActiveTab(id);
            closeStudentDetails();
          }}
        />

        {/* ------------------------------------------------ settings */}
        {activeTab === "settings" && canViewSettings && (
          <>
            {canWriteSettings && (
              <Card title={editingId ? "Edit Reward Settings" : "Add Reward Settings"}>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="form-grid">
                    <div>
                      <label className="label label-required" htmlFor="rule-para">Para number</label>
                      <input
                        id="rule-para"
                        name="para_number"
                        value={form.para_number}
                        onChange={handleChange}
                        placeholder="Para number"
                        type="text"
                        maxLength={100}
                        className="input w-full"
                        required
                      />
                    </div>
                    <div>
                      <label className="label label-required" htmlFor="rule-days">Limit days</label>
                      <input
                        id="rule-days"
                        name="days_limit"
                        value={form.days_limit}
                        onChange={handleChange}
                        placeholder="Limit days"
                        type="number"
                        min="1"
                        className="input w-full"
                        required
                      />
                    </div>
                    <div>
                      <label className="label label-required" htmlFor="rule-excellent">Excellent amount</label>
                      <input
                        id="rule-excellent"
                        name="excellent_amount"
                        value={form.excellent_amount}
                        onChange={handleChange}
                        placeholder="Excellent amount"
                        type="number"
                        min="0"
                        step="any"
                        className="input w-full"
                        required
                      />
                    </div>
                    <div>
                      <label className="label label-required" htmlFor="rule-very-good">Very Good amount</label>
                      <input
                        id="rule-very-good"
                        name="very_good_amount"
                        value={form.very_good_amount}
                        onChange={handleChange}
                        placeholder="Very Good amount"
                        type="number"
                        min="0"
                        step="any"
                        className="input w-full"
                        required
                      />
                    </div>
                    <div>
                      <label className="label label-required" htmlFor="rule-good">Good amount</label>
                      <input
                        id="rule-good"
                        name="good_amount"
                        value={form.good_amount}
                        onChange={handleChange}
                        placeholder="Good amount"
                        type="number"
                        min="0"
                        step="any"
                        className="input w-full"
                        required
                      />
                    </div>
                  </div>
                  <div className="form-actions">
                    {editingId && (
                      <Button type="button" variant="secondary" onClick={resetForm}>
                        Cancel
                      </Button>
                    )}
                    <Button type="submit" variant="primary" loading={savingRule} disabled={savingRule}>
                      {editingId ? "Update Settings" : "Save Settings"}
                    </Button>
                  </div>
                </form>
              </Card>
            )}

            <Card
              title="Para Reward Settings"
              description="One set of reward rules for the whole school (all branches)."
              padded={false}
            >
              {loadingRules ? (
                <LoadingState label="Loading reward settings…" />
              ) : rules.length === 0 ? (
                <EmptyState title="No reward settings yet." />
              ) : (
                <div className="table-wrap !rounded-none !border-0">
                  <table className="data-table table-stack">
                    <thead>
                      <tr>
                        <th>Para</th>
                        <th>Limit</th>
                        <th className="num">Excellent</th>
                        <th className="num">Very Good</th>
                        <th className="num">Good</th>
                        {(canWriteSettings || canDeleteSettings) && <th className="actions">Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rules.map((rule) => (
                        <tr key={rule.id}>
                          <td data-label="Para" data-primary>Para {rule.para_number}</td>
                          <td data-label="Limit">{rule.days_limit} days</td>
                          <td data-label="Excellent" className="num">₹{rule.excellent_amount}</td>
                          <td data-label="Very Good" className="num">₹{rule.very_good_amount}</td>
                          <td data-label="Good" className="num">₹{rule.good_amount}</td>
                          {(canWriteSettings || canDeleteSettings) && (
                            <td className="actions">
                              <div className="flex flex-wrap justify-end gap-2">
                                {canWriteSettings && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    icon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
                                    onClick={() => editRule(rule)}
                                  >
                                    Edit
                                  </Button>
                                )}
                                {canDeleteSettings && (
                                  <Button
                                    size="sm"
                                    variant="danger-outline"
                                    icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                                    onClick={() => deleteRule(rule)}
                                  >
                                    Delete
                                  </Button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}

        {/* ------------------------------------------------ entry */}
        {activeTab === "entry" && canViewRewards && (
          <>
            <Card
              title="Student Reward Entry"
              description="Choose a class and section to see the full student roster. Select a student to view their history or enter a reward."
            >
              {classSectionFilters("entry", false)}
            </Card>

            <Card
              title={
                selectedClass && selectedSection
                  ? `${selectedClass} · Section ${selectedSection}`
                  : studentSearch.trim()
                    ? "Search Results"
                    : "Students"
              }
              description={
                loadingStudents
                  ? "Loading students..."
                  : `${filteredStudents.length} student${filteredStudents.length === 1 ? "" : "s"}`
              }
              actions={
                <SearchInput
                  value={studentSearch}
                  onChange={setStudentSearch}
                  placeholder="Search name, admission no. or roll"
                  label="Search students"
                  wrapperClassName="w-full sm:w-72"
                />
              }
              padded={false}
            >
              {loadingStudents ? (
                <LoadingState label="Loading students…" />
              ) : (!selectedClass || !selectedSection) && !studentSearch.trim() ? (
                <EmptyState
                  icon={<Users className="h-6 w-6" aria-hidden="true" />}
                  title="Pick a class and section"
                  description="Select a class and section, or search by name, admission no., or roll."
                />
              ) : filteredStudents.length === 0 ? (
                <EmptyState
                  title={
                    students.length || studentSearch.trim()
                      ? "No students match your search."
                      : "No active students found for this class and section."
                  }
                />
              ) : (
                <div className="table-wrap !rounded-none !border-0">
                  <table className="data-table table-stack">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Admission No.</th>
                        <th>Roll</th>
                        <th>Prizes won</th>
                        <th className="num">Total amount</th>
                        <th className="actions"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredStudents.map((student) => {
                        const rewards = studentRewards.filter(
                          (reward) => reward.student_id === student.student_id
                        );
                        const wins = rewards.filter((reward) => reward.is_eligible).length;
                        const amount = rewards.reduce(
                          (total, reward) => total + reward.reward_amount,
                          0
                        );

                        return (
                          <tr key={student.student_id}>
                            <td data-label="Student" data-primary>
                              <span className="font-medium text-neutral-900">{student.student_name}</span>
                              {(!selectedClass || !selectedSection) && (
                                <span className="block text-xs text-neutral-500">
                                  {student.class_name}
                                  {student.section ? ` · Section ${student.section}` : ""}
                                </span>
                              )}
                            </td>
                            <td data-label="Admission No.">{student.admission_no}</td>
                            <td data-label="Roll">{student.roll_number || "—"}</td>
                            <td data-label="Prizes won">
                              <Badge tone="success">{wins}</Badge>
                            </td>
                            <td data-label="Total amount" className="num">{money(amount)}</td>
                            <td className="actions">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => openStudentDetails(student.student_id)}
                              >
                                {canWriteRewards ? "View / Add" : "View"}
                                <ChevronRight className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}

        {/* ------------------------------------------------ dashboard */}
        {activeTab === "dashboard" && canViewRewards && (
          <>
            <Card
              title="Student Reward Dashboard"
              description={
                <>
                  Track prize wins and reward amounts for the school and branch selected in the header
                  {academicYear ? `, academic year ${academicYear}` : ""}.
                </>
              }
            >
              {classSectionFilters("dashboard", true)}
            </Card>

            {reportMessage && <Alert tone="danger">{reportMessage}</Alert>}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="kpi">
                <span className="kpi-icon bg-primary-50 text-primary-700">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="kpi-label">Reward entries</p>
                  <p className="kpi-value">{studentRewards.length}</p>
                </div>
              </div>
              <div className="kpi">
                <span className="kpi-icon bg-accent-50 text-accent-700">
                  <Award className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="kpi-label">Prizes won</p>
                  <p className="kpi-value">{totalPrizesWon}</p>
                </div>
              </div>
              <div className="kpi">
                <span className="kpi-icon bg-warning-50 text-warning-700">
                  <WalletCards className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="kpi-label">Total reward amount</p>
                  <p className="kpi-value break-words">{money(totalRewardAmount)}</p>
                </div>
              </div>
            </div>

            <Card
              title="Student Prize Summary"
              description="Select a student to review their full reward history."
              padded={false}
            >
              {loadingReport ? (
                <LoadingState label="Loading report…" />
              ) : studentSummaries.length === 0 ? (
                <EmptyState title="No student rewards found." />
              ) : (
                <div className="table-wrap !rounded-none !border-0">
                  <table className="data-table table-stack">
                    <thead>
                      <tr>
                        <th>Branch</th>
                        <th>Class / Section</th>
                        <th>Admission No</th>
                        <th>Student</th>
                        <th>Prizes Won</th>
                        <th className="num">Total Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {studentSummaries.map((student) => (
                        <tr key={student.student_id}>
                          <td data-label="Branch">{student.branch || "—"}</td>
                          <td data-label="Class / Section">{student.class_name} / {student.section}</td>
                          <td data-label="Admission No">{student.admission_no}</td>
                          <td data-label="Student" data-primary>
                            <button
                              type="button"
                              onClick={() => openStudentDetails(student.student_id)}
                              className="btn-link text-left font-medium"
                            >
                              {student.student_name}
                            </button>
                          </td>
                          <td data-label="Prizes Won">
                            <Badge tone="success">{student.prizes_won}</Badge>
                          </td>
                          <td data-label="Total Amount" className="num">{money(student.reward_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card
              title="Para and Day-limit Winners"
              description="Compare student wins for each configured Para limit."
              padded={false}
            >
              {paraLimitSummaries.length === 0 ? (
                <EmptyState title="No Para results found." />
              ) : (
                <div className="table-wrap !rounded-none !border-0">
                  <table className="data-table table-stack">
                    <thead>
                      <tr>
                        <th>Para</th>
                        <th>Day Limit</th>
                        <th className="num">Student Entries</th>
                        <th className="num">Students Won</th>
                        <th className="num">Total Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paraLimitSummaries.map((summary) => (
                        <tr key={`${summary.para_number}-${summary.days_limit}`}>
                          <td data-label="Para" data-primary>Para {summary.para_number}</td>
                          <td data-label="Day Limit">{summary.days_limit} days</td>
                          <td data-label="Student Entries" className="num">{summary.entries}</td>
                          <td data-label="Students Won" className="num">{summary.winners}</td>
                          <td data-label="Total Amount" className="num">{money(summary.reward_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card
              title="Reward Entry Details"
              description="Full list of rewards matching the selected filters."
              padded={false}
            >
              {studentRewards.length === 0 ? (
                <EmptyState title="No reward entries found." />
              ) : (
                <div className="table-wrap !rounded-none !border-0">
                  <table className="data-table table-stack">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Branch / Class / Section</th>
                        <th>Para</th>
                        <th>Limit</th>
                        <th className="num">Days Taken</th>
                        <th>Performance</th>
                        <th>Result</th>
                        <th className="num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {studentRewards.map((reward) => (
                        <tr key={reward.id}>
                          <td data-label="Student" data-primary>{reward.student_name}</td>
                          <td data-label="Branch / Class / Section">
                            {[reward.branch, reward.class_name, reward.section].filter(Boolean).join(" / ")}
                          </td>
                          <td data-label="Para">Para {reward.para_number}</td>
                          <td data-label="Limit">{reward.days_limit} days</td>
                          <td data-label="Days Taken" className="num">{reward.no_of_days}</td>
                          <td data-label="Performance">{reward.performance_type}</td>
                          <td data-label="Result">{resultBadge(reward.is_eligible)}</td>
                          <td data-label="Amount" className="num">{money(reward.reward_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}
      </div>

      {/* ------------------------------------------------ student dialog */}
      <Modal
        open={Boolean(selectedStudent)}
        onClose={closeStudentDetails}
        size="xl"
        title={selectedStudent?.student_name}
        description={
          selectedStudent
            ? `${selectedStudent.admission_no} · Roll ${selectedStudent.roll_number || "—"} · ${selectedStudent.class_name} · Section ${selectedStudent.section}${academicYear ? ` · ${academicYear}` : ""}`
            : undefined
        }
        footer={
          <>
            <Button type="button" variant="secondary" onClick={closeStudentDetails}>
              Close
            </Button>
            {canWriteRewards && (
              <Button
                type="submit"
                form={REWARD_FORM_ID}
                variant="primary"
                loading={savingReward}
                disabled={savingReward || !selectedRule}
              >
                {savingReward
                  ? "Saving..."
                  : editingStudentRewardId
                    ? "Update reward"
                    : "Save reward"}
              </Button>
            )}
          </>
        }
      >
        {selectedStudent && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="kpi">
                <div className="min-w-0">
                  <p className="kpi-label">Total reward entries</p>
                  <p className="kpi-value">{selectedStudentRewards.length}</p>
                </div>
              </div>
              <div className="kpi">
                <div className="min-w-0">
                  <p className="kpi-label">Prizes won</p>
                  <p className="kpi-value">{selectedStudentWins}</p>
                </div>
              </div>
              <div className="kpi">
                <div className="min-w-0">
                  <p className="kpi-label">Total reward amount</p>
                  <p className="kpi-value break-words">{money(selectedStudentAmount)}</p>
                </div>
              </div>
            </div>

            <section>
              <h3 className="section-title mb-2">Previous reward history</h3>
              {selectedStudentRewards.length === 0 ? (
                <EmptyState title="No previous rewards for this student." />
              ) : (
                <div className="table-wrap">
                  <table className="data-table table-stack">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Para</th>
                        <th>Day limit</th>
                        <th className="num">Days taken</th>
                        <th>Performance</th>
                        <th>Result</th>
                        <th className="num">Amount</th>
                        {(canWriteRewards || canDeleteRewards) && <th className="actions">Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {selectedStudentRewards.map((reward) => (
                        <tr
                          key={reward.id}
                          className={editingStudentRewardId === reward.id ? "bg-warning-50" : undefined}
                        >
                          <td data-label="Date" className="whitespace-nowrap">{reward.completed_date || "—"}</td>
                          <td data-label="Para" data-primary>Para {reward.para_number}</td>
                          <td data-label="Day limit">{reward.days_limit} days</td>
                          <td data-label="Days taken" className="num">{reward.no_of_days}</td>
                          <td data-label="Performance">{reward.performance_type}</td>
                          <td data-label="Result">{resultBadge(reward.is_eligible)}</td>
                          <td data-label="Amount" className="num">{money(reward.reward_amount)}</td>
                          {(canWriteRewards || canDeleteRewards) && (
                            <td className="actions">
                              <div className="flex flex-wrap justify-end gap-2">
                                {canWriteRewards && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => startEditStudentReward(reward)}
                                  >
                                    Edit
                                  </Button>
                                )}
                                {canDeleteRewards && (
                                  <Button
                                    size="sm"
                                    variant="danger-outline"
                                    onClick={() => deleteStudentReward(reward)}
                                    disabled={deletingRewardId === reward.id}
                                  >
                                    {deletingRewardId === reward.id ? "Deleting..." : "Delete"}
                                  </Button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {canWriteRewards && (
              <section className="form-section">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="section-title">
                    {editingStudentRewardId ? "Edit reward entry" : "Add a reward for this student"}
                  </h3>
                  {editingStudentRewardId && (
                    <Button type="button" size="sm" variant="ghost" onClick={resetRewardForm}>
                      Cancel edit
                    </Button>
                  )}
                </div>
                {!loadingRules && rules.length === 0 && (
                  <Alert tone="warning" className="mb-3">
                    No reward settings are configured yet. Add them in Hifz Reward Settings first.
                  </Alert>
                )}
                <form
                  id={REWARD_FORM_ID}
                  onSubmit={saveStudentReward}
                  className="grid grid-cols-1 gap-4 sm:grid-cols-2"
                >
                  <div>
                    <label className="label label-required" htmlFor="reward-para">Para</label>
                    <select
                      id="reward-para"
                      className="select w-full"
                      value={selectedPara}
                      onChange={(event) => {
                        setSelectedPara(event.target.value);
                        setSelectedRuleId("");
                      }}
                      required
                    >
                      <option value="">Select Para</option>
                      {paraOptions.map((para) => (
                        <option key={para} value={para}>Para {para}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label label-required" htmlFor="reward-rule">Day-limit category</label>
                    <select
                      id="reward-rule"
                      className="select w-full"
                      value={selectedRuleId}
                      onChange={(event) => setSelectedRuleId(event.target.value)}
                      disabled={!selectedPara}
                      required
                    >
                      <option value="">Select category</option>
                      {paraRules.map((rule) => (
                        <option key={rule.id} value={rule.id}>
                          Limit {rule.days_limit} days
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label label-required" htmlFor="reward-days">Days taken</label>
                    <input
                      id="reward-days"
                      className="input w-full"
                      value={daysTaken}
                      onChange={(event) => setDaysTaken(event.target.value)}
                      type="number"
                      min="1"
                      required
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="reward-performance">Performance</label>
                    <select
                      id="reward-performance"
                      className="select w-full"
                      value={performance}
                      onChange={(event) => setPerformance(event.target.value)}
                    >
                      <option value="Excellent">Excellent</option>
                      <option value="Very Good">Very Good</option>
                      <option value="Good">Good</option>
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="reward-completed-date">Completed date</label>
                    <input
                      id="reward-completed-date"
                      className="input w-full"
                      type="date"
                      value={completedDate}
                      max={todayIso()}
                      onChange={(event) => setCompletedDate(event.target.value)}
                    />
                  </div>
                  {selectedRule && (
                    <Alert tone="success" className="sm:col-span-2">
                      Limit {selectedRule.days_limit} days · Excellent ₹{selectedRule.excellent_amount}
                      {" · "}Very Good ₹{selectedRule.very_good_amount}
                      {" · "}Good ₹{selectedRule.good_amount}
                    </Alert>
                  )}
                </form>
              </section>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default HifzRewards;
