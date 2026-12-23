import React, { useState, useEffect, useCallback, useRef } from "react";
import { ChevronDown } from "lucide-react";
import api from "../api";
import { useSchoolSettings } from "../hooks/useSchoolSettings";
import { UserIcon } from "./icons";
import { notify } from "../ui";

// --- Constants & Styles ---
const INPUT_STYLE = "input";
const LABEL_STYLE = "label";

// Keyboard hints for fields whose change handler already restricts the value
// to digits (Aadhaar, PIN) or to a "+91" phone number. They do not alter the value.
const INPUT_MODE_HINTS: Record<string, "numeric" | "tel"> = {
  Adharcardno: "numeric",
  FatherAadhar: "numeric",
  MotherAadhar: "numeric",
  presentPin: "numeric",
  phone: "tel",
  FatherPhone: "tel",
  SecondaryPhone: "tel",
  SmsNo: "tel",
  GuardianContactNo: "tel",
};

// --- Helper Components ---

// 1. Collapsible Section
const CollapsibleSection = React.memo(
  ({
    title,
    children,
    defaultOpen = false,
  }: {
    title: string;
    children: React.ReactNode;
    defaultOpen?: boolean;
  }) => {
    const [isOpen, setIsOpen] = useState(defaultOpen);
    return (
      <section className="card overflow-hidden">
        <button
          type="button"
          aria-expanded={isOpen}
          className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-neutral-50 sm:px-5 ${isOpen ? "border-b border-neutral-200" : ""}`}
          onClick={() => setIsOpen(!isOpen)}
        >
          <h3 className="section-title">
            {title}
          </h3>
          <span className="flex shrink-0 items-center gap-1 text-[13px] font-medium text-primary-700">
            {isOpen ? "Collapse" : "Expand"}
            <ChevronDown
              className={`h-4 w-4 transition-transform ${isOpen ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </span>
        </button>
        {isOpen && (
          <div className="card-body form-grid xl:grid-cols-4">
            {children}
          </div>
        )}
      </section>
    );
  }
);

// 2. Form Field Helper
interface FormFieldProps {
  label: string;
  name: string;
  value?: any;
  checked?: boolean;
  onChange: (e: React.ChangeEvent<any>) => void;
  type?: string;
  required?: boolean;
  as?: "input" | "select" | "textarea" | "checkbox";
  children?: React.ReactNode;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}

interface DocumentType {
  id: number;
  code: string;
  name: string;
}

interface PendingDocument {
  document_type_id: number;
  document_type_name: string;
  document_no: string;
  file: File;
}

const FormField = React.memo(
  ({
    label,
    name,
    value,
    checked,
    onChange,
    type = "text",
    required = false,
    as = "input",
    children,
    disabled = false,
    placeholder,
    className,
  }: FormFieldProps) => {
    const inputId = `field_${name}`;

    if (type === "checkbox") {
      return (
        <div className={`flex min-h-[2.5rem] items-center gap-2 ${className || ""}`}>
          <input
            type="checkbox"
            name={name}
            id={inputId}
            checked={checked}
            onChange={onChange}
            className="h-5 w-5 cursor-pointer"
            disabled={disabled}
          />
          <label
            htmlFor={inputId}
            className="text-sm text-neutral-700 cursor-pointer select-none"
          >
            {label}
          </label>
          {children}
        </div>
      );
    }

    return (
      <div className={className}>
        <label htmlFor={inputId} className={`${LABEL_STYLE} ${required ? "label-required" : ""}`}>
          {label}
        </label>
        {as === "input" && (
          <input
            type={type}
            name={name}
            id={inputId}
            value={value || ""}
            onChange={onChange}
            className={INPUT_STYLE}
            disabled={disabled}
            placeholder={placeholder}
            inputMode={INPUT_MODE_HINTS[name]}
            aria-required={required || undefined}
          />
        )}
        {as === "select" && (
          <select
            name={name}
            id={inputId}
            value={value || ""}
            onChange={onChange}
            className="select"
            disabled={disabled}
            aria-required={required || undefined}
          >
            {children}
          </select>
        )}
        {as === "textarea" && (
          <textarea
            name={name}
            id={inputId}
            value={value || ""}
            onChange={onChange}
            className="textarea"
            rows={2}
            disabled={disabled}
            placeholder={placeholder}
          />
        )}
      </div>
    );
  }
);

// 3. Photo Upload Helper
const PhotoUpload = React.memo(
  ({
    title,
    photo,
    onPhotoChange,
    id,
    isViewMode,
  }: {
    title: string;
    photo: string | null;
    onPhotoChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    id: string;
    isViewMode: boolean;
  }) => {
    return (
      <div className="flex w-28 flex-col items-center">
        <span className={LABEL_STYLE}>{title}</span>
        <div className="w-28 h-28 rounded-lg bg-neutral-100 mb-2 flex items-center justify-center overflow-hidden border-2 border-dashed border-neutral-300 hover:border-primary-500 transition-colors">
          {photo ? (
            <img
              src={photo}
              alt={title}
              className="w-full h-full object-cover"
            />
          ) : (
            <UserIcon className="w-12 h-12 text-neutral-400" aria-hidden="true" />
          )}
        </div>
        {!isViewMode && (
          <>
            <input
              type="file"
              id={id}
              className="hidden"
              accept="image/*"
              onChange={onPhotoChange}
            />
            <label
              htmlFor={id}
              className="btn btn-secondary btn-sm w-full cursor-pointer"
            >
              Upload
            </label>
          </>
        )}
      </div>
    );
  }
);

interface CreateStudentProps {
  mode: "create" | "view" | "edit";
  studentData?: any;
  onSave?: (data: any, exit: boolean) => void;
  onCancel: () => void;
  onEdit?: () => void;
}

const CreateStudent: React.FC<CreateStudentProps> = ({
  mode,
  studentData,
  onSave,
  onCancel,
  onEdit,
}) => {
  // Admission categories this school uses (School Management)
  const { admissionCategories } = useSchoolSettings();
  const formRef = useRef<HTMLFormElement>(null);
  const [classList, setClassList] = useState<string[]>([]);
  const [sectionList, setSectionList] = useState<string[]>([]);
  const [branchOptions, setBranchOptions] = useState<{ branch_name: string, location_code: string }[]>([]);
  const [locationOptions, setLocationOptions] = useState<{ code: string, name: string }[]>([]);
  const [academicYearOptions, setAcademicYearOptions] = useState<{ code: string, name: string }[]>([]);
  const isViewMode = mode === "view";
  const currentBranch = localStorage.getItem("currentBranch");
  const isAllBranch = currentBranch === "All" || currentBranch === "All Branches";
  const canSelectBranch = mode === "create" && isAllBranch;
  const currentLocation = localStorage.getItem("currentLocation");
  const isAllLocation = currentLocation === "All" || currentLocation === "All Locations";
  const canSelectLocation = mode === "create" && isAllLocation;



  const initialFormData: Record<string, any> = {
    admissionNo: "",
    enrollment_no: "",
    first_name: "",
    last_name: "",
    gender: "",
    dob: "",
    Doa: "",
    BloodGroup: "",
    Adharcardno: "",
    Religion: "",
    phone: "",
    email: "",
    address: "",
    Category: "",
    class: "",
    section: "",
    Roll_Number: "",
    admission_date: new Date().toISOString().split('T')[0],
    status: "Active",
    MotherTongue: "",
    Caste: "",
    StudentType: "",
    House: "",
    StudentHeight: "",
    StudentWeight: "",
    SamagraId: "",
    ChildId: "",
    PEN: "",
    permanentCity: "",
    previousSchoolName: "",
    primaryIncomePerYear: "",
    secondaryIncomePerYear: "",
    primaryOfficeAddress: "",
    secondaryOfficeAddress: "",
    Hobbies: "",
    SecondLanguage: "",
    ThirdLanguage: "",
    GroupUniqueId: "",
    serviceNumber: "",
    EmploymentservingStatus: "",
    StudentStatus: "",
    ApaarId: "",
    Stream: "",
    EmploymentCategory: "",
    Fatherfirstname: "",
    FatherLastName: "",
    FatherPhone: "",
    SmsNo: "",
    FatherEmail: "",
    PrimaryQualification: "",
    FatherOccuption: "",
    FatherCompany: "",
    FatherDesignation: "",
    FatherAadhar: "",
    FatherOrganizationId: "",
    FatherOtherOrganization: "",
    Motherfirstname: "",
    MothermiddleName: "",
    Motherlastname: "",
    SecondaryPhone: "",
    SecondaryEmail: "",
    SecondaryQualification: "",
    SecondaryOccupation: "",
    SecondaryCompany: "",
    SecondaryDesignation: "",
    MotherAadhar: "",
    MotherOrganizationId: "",
    MotherOtherOrganization: "",
    GuardianName: "",
    GuardianRelation: "",
    GuardianQualification: "",
    GuardianOccupation: "",
    GuardianDesignation: "",
    GuardianDepartment: "",
    GuardianOfficeAddress: "",
    GuardianContactNo: "",

    AdmissionCategory: "",
    AdmissionClass: "",
    location: localStorage.getItem('location') || '',
    branch: localStorage.getItem('branch') || '',
    academic_year: localStorage.getItem('academicYear') || "",
    presentAddress: "",
    presentCity: "",
    presentPin: "",
    permanentAddress: "",
    permanentCity_ui: "",
    isSameAddress: false,
    // Previous School Details (New Fields)
    SchoolName: "",
    PreviousSchoolClass: "",
    TCNumber: "",
    PreviousAdmissionNumber: "",
  };

  const [formData, setFormData] = useState<Record<string, any>>(initialFormData);



  // Helper to derive location from branch name
  const deriveLocationFromBranch = (branchName: string, branches: any[], availableLocations: any[]) => {
    const selectedBranch = branches.find((b: any) => b.branch_name === branchName);
    if (selectedBranch) {
      const code = (selectedBranch.location_code || '').trim().toUpperCase();
      // Find matching location by code (case-insensitive)
      const match = availableLocations.find(l => l.code.toUpperCase() === code);
      if (match) {
        return match.name;
      }
    }
    return "";
  };

  // Photos
  const [studentPhoto, setStudentPhoto] = useState<string | null>(null);
  const [fatherPhoto, setFatherPhoto] = useState<string | null>(null);
  const [motherPhoto, setMotherPhoto] = useState<string | null>(null);
  const [guardianPhoto, setGuardianPhoto] = useState<string | null>(null);

  // History State
  const [academicHistory, setAcademicHistory] = useState<any[]>([]);

  // Documents
  const [checkedDocuments, setCheckedDocuments] = useState<string[]>([]);
  const [documentTypes, setDocumentTypes] = useState<DocumentType[]>([]);
  const [selectedDocTypeId, setSelectedDocTypeId] = useState<string>("");
  const [selectedDocNo, setSelectedDocNo] = useState<string>("");
  const [selectedDocFile, setSelectedDocFile] = useState<File | null>(null);
  const [pendingDocuments, setPendingDocuments] = useState<PendingDocument[]>([]);
  const [documentUploadError, setDocumentUploadError] = useState<string>("");
  const [documentUploadSuccess, setDocumentUploadSuccess] = useState<string>("");

  // Load student data for edit/view
  useEffect(() => {
    if (studentData) {
      console.log("CreateStudent received studentData:", studentData);
      console.log("Keys in studentData:", Object.keys(studentData));

      const mapped = { ...initialFormData };

      Object.keys(initialFormData).forEach((key) => {
        const val =
          studentData[key] ??
          studentData[key.replace(/_/g, "")] ??
          studentData[key.toLowerCase()] ??
          mapped[key];

        mapped[key] = val;

        // Debug specific fields
        if (["Roll_Number", "AdmissionCategory", "StudentStatus", "BloodGroup"].includes(key)) {
          console.log(`Mapping ${key}: studentData[${key}]=${studentData[key]}, Result=${val}`);
        }
      });

      // Normalize Branch and Location (Case-insensitive match)
      // Removed hardcoded branch normalization to support dynamic branches
      // const branchOptions = ["North", "South", "East", "West", "NorthEast"];
      // if (mapped.branch) {
      //   const match = branchOptions.find(opt => opt.toLowerCase() === mapped.branch.trim().toLowerCase());
      //   if (match) mapped.branch = match;
      // }

      const locationOptions = ["Hyderabad", "Mumbai", "Bangalore"];
      if (mapped.location) {
        const match = locationOptions.find(opt => opt.toLowerCase() === mapped.location.trim().toLowerCase());
        if (match) mapped.location = match;
      }

      mapped.admissionNo = studentData.admission_no ?? mapped.admissionNo;
      mapped.presentAddress = studentData.address ?? "";
      mapped.class = studentData.class ?? studentData.clazz ?? "";

      // Explicit Mapping for Previous School Details
      mapped.SchoolName = studentData.SchoolName || "";
      mapped.PreviousSchoolClass = studentData.PreviousSchoolClass || "";
      mapped.TCNumber = studentData.TCNumber || "";
      mapped.PreviousAdmissionNumber = studentData.AdmissionNumber || ""; // Back from backend is AdmissionNumber

      console.log("Mapped formData:", mapped);
      setFormData(mapped);
      setCheckedDocuments(studentData.documents || []);
      setMotherPhoto(studentData.photos?.mother || null);
      setGuardianPhoto(studentData.photos?.guardian || null);

      // Fetch History
      if (studentData.student_id || studentData.id) {
        api.get(`/students/${studentData.student_id || studentData.id}/history`)
          .then(res => setAcademicHistory(res.data.history || []))
          .catch(console.error);
      }
    }
  }, [studentData]);

  // Consolidated into the main useEffect above to ensure we have branches loaded before deriving location
  // Leaving this empty or removing.
  useEffect(() => {
    // Intentionally left empty - logic moved to combined useEffect
  }, []);
  useEffect(() => {
    const fetchSections = async () => {
      if (!formData.class) {
        setSectionList([]);
        return;
      }

      try {
        const branch = formData.branch || localStorage.getItem('currentBranch') || 'All';
        const academicYear = formData.academic_year || localStorage.getItem('academicYear') || '';
        const res = await api.get('/sections', {
          params: {
            class: formData.class,
            branch,
            academic_year: academicYear,
          }
        });
        setSectionList(res.data.sections || []);
      } catch (err) {
        console.error('Failed to load sections', err);
        setSectionList([]);
      }
    };

    fetchSections();
  }, [formData.class, formData.branch, formData.academic_year]);
  useEffect(() => {
    // Fetch Classes
    api
      .get(`/classes`)
      .then((res) => {
        const list = res.data.classes || [];
        list.sort((a: any, b: any) => a.id - b.id);
        setClassList(list.map((c: any) => c.class_name));
      })
      .catch((err) => {
        console.error("Failed to load classes", err);
      });

    const loadDocumentTypes = async () => {
      try {
        const res = await api.get('/documents/types');
        setDocumentTypes(res.data || []);
      } catch (err) {
        console.error('Failed to load document types', err);
      }
    };
    loadDocumentTypes();

    // Fetch Master Data: Branches, Locations, Academic Years
    Promise.all([
      api.get("/branches"),
      api.get("/org/locations"),
      api.get("/org/academic-years")
    ])
      .then(([branchRes, locRes, yearRes]) => {
        // 1. Process Locations
        const locs = locRes.data.locations || [];
        setLocationOptions(locs);

        // 2. Process Academic Years
        const years = yearRes.data.academic_years || [];
        setAcademicYearOptions(years);

        // 3. Process Branches
        let branches: any[] = [];
        if (branchRes.data.branches) {
          branches = branchRes.data.branches.map((b: any) => ({
            branch_name: b.branch_name,
            location_code: b.location_code
          }));
          setBranchOptions(branches);
        }

        // 4. Auto-Set Branch and Location (if in Create mode)
        if (mode === "create") {
          const savedBranch = localStorage.getItem("currentBranch");
          const savedUser = localStorage.getItem("user");
          let userBranch = "";

          if (savedUser) {
            try {
              const u = JSON.parse(savedUser);
              userBranch = u.branch;
            } catch (e) {
              console.error("Error parsing user from localStorage", e);
            }
          }

          let targetBranch = "";
          const isAllBranch = savedBranch === "All" || savedBranch === "All Branches";

          if (savedBranch && !isAllBranch) {
            targetBranch = savedBranch;
          } else if (userBranch) {
            targetBranch = userBranch;
          }

          if (!targetBranch && !isAllBranch) {
            const storedBranch = localStorage.getItem("branch") || "";
            if (storedBranch) {
              targetBranch = storedBranch;
            } else if (branches.length > 0) {
              targetBranch = branches[0].branch_name;
            }
          }

          if (targetBranch) {
            // Pass the loaded 'branches' and 'locs' to the helper
            const derivedLoc = deriveLocationFromBranch(targetBranch, branches, locs);

            let normalizedYear = formData.academic_year;
            // Normalize Academic Year: Match "2025-2026" to "2025 - 2026"
            const currentYearLocal = localStorage.getItem('academicYear') || "";
            const yearMatch = years.find((y: any) => y.name.replace(/\s/g, '') === currentYearLocal.replace(/\s/g, ''));
            if (yearMatch) {
              normalizedYear = yearMatch.name;
            }

            setFormData(prev => ({
              ...prev,
              branch: targetBranch,
              location: derivedLoc || prev.location,
              academic_year: normalizedYear
            }));
          } else if (isAllBranch) {
            setFormData(prev => ({
              ...prev,
              branch: "",
              location: "",
              academic_year: prev.academic_year || (localStorage.getItem("academicYear") || "")
            }));
          }
        }

      })
      .catch(err => console.error("Failed to load master data", err));

  }, [mode]);

  // Removing logic from the other useEffect to avoid conflicts? 
  // The other useEffect [mode] (lines 398-429) was doing similar thing but without access to branchOptions for location.
  // I will leave that one empty or remove it. Better to remove it to avoid double setting.

  // Handle Inputs  
  const handleInputChange = useCallback(
    (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >
    ) => {
      const { name, value, type } = e.target;

      if (isViewMode) return;

      // Auto-update location when branch changes
      if (name === 'branch') {
        const newLocation = deriveLocationFromBranch(value, branchOptions, locationOptions);
        setFormData(prev => ({ ...prev, [name]: value, location: newLocation || prev.location }));
        return;
      }

      // Checkbox logic
      if (type === "checkbox") {
        const { checked } = e.target as HTMLInputElement;

        setFormData((prev) => {
          const updated = { ...prev, [name]: checked };
          if (name === "isSameAddress") {
            updated.permanentAddress = checked ? prev.presentAddress : "";
            updated.permanentCity_ui = checked ? prev.presentCity : "";
            updated.permanentPin = checked ? prev.presentPin : "";
          }
          return updated;
        });
        return;
      }

      // Aadhaar Formatting
      if (
        name === "Adharcardno" ||
        name === "FatherAadhar" ||
        name === "MotherAadhar"
      ) {
        let digits = value.replace(/\D/g, "").slice(0, 12);
        const formatted = digits.match(/.{1,4}/g)?.join("-") || "";

        setFormData((prev) => ({
          ...prev,
          [name]: formatted,
        }));
        return;
      }
      if (name === "presentPin") {
        // Only digits, max 6
        const digits = value.replace(/\D/g, "").slice(0, 6);

        setFormData((prev) => ({
          ...prev,
          presentPin: digits,
        }));
        return;
      }
      if (name === "Roll_Number") {
        // Allow only digits (no minus, no decimals)
        const digits = value.replace(/\D/g, "");

        setFormData((prev) => ({
          ...prev,
          Roll_Number: digits,
        }));
        return;
      }


      // Phone formatting with +91 prefix
      // Phone formatting with +91 prefix (stable typing)
      if (
        name === "phone" ||
        name === "FatherPhone" ||
        name === "SecondaryPhone" ||
        name === "SmsNo" ||
        name === "GuardianContactNo"
      ) {
        let input = value;

        // Ensure prefix exists
        if (!input.startsWith("+91 ")) {
          // User deleted prefix → restore it
          input = "+91 " + input.replace(/\D/g, "");
        }

        // Extract digits after +91 
        let digits = input.replace("+91 ", "").replace(/\D/g, "");

        // Limit to 10 digits
        digits = digits.slice(0, 10);

        // Final value = "+91 " + digits
        const finalValue = "+91 " + digits;


        // Update state
        setFormData((prev) => ({
          ...prev,
          [name]: finalValue,
        }));

        return;
      }



      // Default input
      setFormData((prev) => ({
        ...prev,
        [name]: value,
      }));
    },
    [isViewMode]
  );




  const handlePhotoChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: React.Dispatch<React.SetStateAction<string | null>>
  ) => {
    if (e.target.files && e.target.files[0]) {
      const reader = new FileReader();
      reader.onloadend = () => setter(reader.result as string);
      reader.readAsDataURL(e.target.files[0]);
    }
  };

  const handleDocumentFileChange = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedDocFile(e.target.files[0]);
    }
  };

  const handleAddPendingDocument = () => {
    setDocumentUploadError("");
    setDocumentUploadSuccess("");

    if (!selectedDocTypeId) {
      setDocumentUploadError("Please select a document type.");
      return;
    }
    if (!selectedDocFile) {
      setDocumentUploadError("Please choose a file to upload.");
      return;
    }

    const docType = documentTypes.find(
      (doc) => String(doc.id) === selectedDocTypeId
    );

    if (!docType) {
      setDocumentUploadError("Selected document type is not available.");
      return;
    }

    setPendingDocuments((prev) => [
      ...prev,
      {
        document_type_id: docType.id,
        document_type_name: docType.name,
        document_no: selectedDocNo,
        file: selectedDocFile,
      },
    ]);

    setSelectedDocTypeId("");
    setSelectedDocNo("");
    setSelectedDocFile(null);
    setDocumentUploadSuccess("Document added to upload queue.");
  };

  const removePendingDocument = (index: number) => {
    setPendingDocuments((prev) => prev.filter((_, idx) => idx !== index));
  };

  const uploadPendingDocuments = async (studentId: number) => {
    if (pendingDocuments.length === 0) {
      return;
    }

    const failures: string[] = [];

    for (const doc of pendingDocuments) {
      const formData = new FormData();
      formData.append('student_id', String(studentId));
      formData.append('document_type_id', String(doc.document_type_id));
      formData.append('file', doc.file);
      if (doc.document_no) {
        formData.append('document_no', doc.document_no);
      }

      try {
        await api.post('/documents/upload', formData, {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        });
      } catch (err: any) {
        failures.push(
          `${doc.document_type_name}: ${err.response?.data?.message || err.message || 'Upload failed'}`
        );
      }
    }

    if (failures.length) {
      throw new Error(failures.join(' | '));
    }

    setPendingDocuments([]);
  };

  const resetForm = () => {
    setFormData(initialFormData);
    setStudentPhoto(null);
    setFatherPhoto(null);
    setMotherPhoto(null);
    setGuardianPhoto(null);
    setCheckedDocuments([]);
    setSelectedDocTypeId("");
    setSelectedDocNo("");
    setSelectedDocFile(null);
    setPendingDocuments([]);
    setDocumentUploadError("");
    setDocumentUploadSuccess("");
  };

  const handleResetClick = (e: React.MouseEvent) => {
    e.preventDefault();
    resetForm();
  };

  const buildPayload = () => {
    return {
      admission_no: formData.admissionNo,
      enrollment_no: formData.enrollment_no,
      first_name: formData.first_name,
      last_name: formData.last_name,
      gender: formData.gender,
      dob: formData.dob,
      Doa: formData.Doa,
      BloodGroup: formData.BloodGroup,
      Adharcardno: formData.Adharcardno,
      Religion: formData.Religion,
      phone: formData.phone,
      email: formData.email,
      address: formData.presentAddress,
      Category: formData.Category,
      class: formData.class,
      section: formData.section,
      Roll_Number: formData.Roll_Number ? Number(formData.Roll_Number) : null,
      admission_date: formData.admission_date,
      status: formData.status,
      MotherTongue: formData.MotherTongue,
      Caste: formData.Caste,
      StudentType: formData.StudentType,
      House: formData.House,
      Fatherfirstname: formData.Fatherfirstname,
      FatherPhone: formData.FatherPhone,
      SmsNo: formData.SmsNo,
      FatherEmail: formData.FatherEmail,
      PrimaryQualification: formData.PrimaryQualification,
      FatherOccuption: formData.FatherOccuption,
      FatherCompany: formData.FatherCompany,
      FatherDesignation: formData.FatherDesignation,
      FatherAadhar: formData.FatherAadhar,
      FatherOrganizationId: formData.FatherOrganizationId,
      FatherOtherOrganization: formData.FatherOtherOrganization,
      Motherfirstname: formData.Motherfirstname,
      MothermiddleName: formData.MothermiddleName,
      Motherlastname: formData.Motherlastname,
      SecondaryPhone: formData.SecondaryPhone,
      SecondaryEmail: formData.SecondaryEmail,
      SecondaryQualification: formData.SecondaryQualification,
      SecondaryOccupation: formData.SecondaryOccupation,
      SecondaryCompany: formData.SecondaryCompany,
      SecondaryDesignation: formData.SecondaryDesignation,
      MotherAadhar: formData.MotherAadhar,
      MotherOrganizationId: formData.MotherOrganizationId,
      MotherOtherOrganization: formData.MotherOtherOrganization,
      GuardianName: formData.GuardianName,
      GuardianRelation: formData.GuardianRelation,
      GuardianQualification: formData.GuardianQualification,
      GuardianOccupation: formData.GuardianOccupation,
      GuardianDesignation: formData.GuardianDesignation,
      GuardianDepartment: formData.GuardianDepartment,
      GuardianOfficeAddress: formData.GuardianOfficeAddress,
      GuardianContactNo: formData.GuardianContactNo,

      AdmissionCategory: formData.AdmissionCategory,
      AdmissionClass: formData.AdmissionClass,
      StudentHeight: formData.StudentHeight ? Number(formData.StudentHeight) : null,
      StudentWeight: formData.StudentWeight ? Number(formData.StudentWeight) : null,
      SamagraId: formData.SamagraId,
      ChildId: formData.ChildId,
      PEN: formData.PEN,
      permanentCity: formData.permanentCity_id,
      previousSchoolName: formData.previousSchoolName,
      primaryIncomePerYear: formData.primaryIncomePerYear ? Number(formData.primaryIncomePerYear) : null,
      secondaryIncomePerYear: formData.secondaryIncomePerYear ? Number(formData.secondaryIncomePerYear) : null,
      primaryOfficeAddress: formData.primaryOfficeAddress,
      secondaryOfficeAddress: formData.secondaryOfficeAddress,
      Hobbies: formData.Hobbies,
      SecondLanguage: formData.SecondLanguage,
      ThirdLanguage: formData.ThirdLanguage,
      GroupUniqueId: formData.GroupUniqueId,
      serviceNumber: formData.serviceNumber,
      EmploymentservingStatus: formData.EmploymentservingStatus,
      StudentStatus: formData.StudentStatus,
      ApaarId: formData.ApaarId,
      Stream: formData.Stream,
      location: formData.location,
      branch: formData.branch,
      academic_year: formData.academic_year,
      photos: {
        student: studentPhoto,
        father: fatherPhoto,
        mother: motherPhoto,
        guardian: guardianPhoto,
      },
      documents: checkedDocuments,
      feeInstallments: formData.feeInstallments,
      // Previous School Details Mapped to Backend
      SchoolName: formData.SchoolName,
      PreviousSchoolClass: formData.PreviousSchoolClass,
      TCNumber: formData.TCNumber,
      AdmissionNumber: formData.PreviousAdmissionNumber, // Map to backend AdmissionNumber (distinct from admission_no)
    };
  };

  const handleSaveClick = async (exit: boolean) => {
    if (
      mode === "create" &&
      (!formData.first_name ||
        !formData.last_name ||
        !formData.admission_date ||
        !formData.AdmissionCategory ||
        !formData.AdmissionClass ||
        !formData.branch ||
        !formData.academic_year ||
        !formData.class ||
        !formData.gender ||
        !formData.dob ||
        !formData.phone ||
        !formData.Adharcardno ||
        !formData.section ||
        !formData.Fatherfirstname ||
        !formData.FatherPhone ||
        !formData.Motherfirstname)
    ) {
      notify("Fill required fields", "warning");
      return;
    }

    const payload = buildPayload();

    try {
      if (mode === "create") {
        const res = await api.post(`/students`, payload);
        const studentId = res.data?.student_id;

        if (!studentId) {
          throw new Error('Student created but student ID was not returned.');
        }

        if (pendingDocuments.length > 0) {
          try {
            await uploadPendingDocuments(studentId);
            notify("Student created and documents uploaded successfully!", "success");
          } catch (uploadError: any) {
            console.error('Document upload error:', uploadError);
            notify(
              `Student created successfully, but document upload failed: ${uploadError.message}`,
              "warning"
            );
          }
        } else {
          notify("Student created successfully!", "success");
        }

        if (onSave) onSave(res.data, exit);

      } else if (mode === "edit") {
        const id = studentData?.student_id || studentData?.id;
        if (!id) {
          notify("Error: Student ID is missing for update.", "error");
          return;
        }

        const res = await api.put(`/students/${id}`, payload);

        if (pendingDocuments.length > 0) {
          try {
            await uploadPendingDocuments(id);
            notify("Student updated and documents uploaded successfully!", "success");
          } catch (uploadError: any) {
            console.error('Document upload error:', uploadError);
            notify(
              `Student updated successfully, but document upload failed: ${uploadError.message}`,
              "warning"
            );
          }
        } else {
          notify("Student updated successfully!", "success");
        }

        // 🔥 IMPORTANT: use backend response
        if (onSave) onSave(res.data.student, exit);
      }

    } catch (error: any) {
      console.error("Error saving student:", error);
      const errorMsg = error.response?.data?.error || error.response?.data?.message || error.message || "Failed to save student";
      notify(`Failed to save student: ${errorMsg}`, "error");
    }

  };

  return (
    <div>
      <form ref={formRef} id="create-student-form">
        <div className="space-y-4">
          {/* HEADER */}
          <div className="page-header mb-0 sm:mb-0">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-neutral-900">
                {mode === "create"
                  ? "Create New Student"
                  : mode === "edit"
                    ? "Edit Student"
                    : "Student Details"}
              </h2>
              {mode !== "view" && (
                <p className="page-subtitle">
                  Fields marked <span className="text-danger-600">*</span> are required.
                </p>
              )}
            </div>
            {mode === "view" && (
              <button
                type="button"
                onClick={onEdit}
                className="btn btn-primary w-full sm:w-auto"
              >
                Edit Student
              </button>
            )}
          </div>

          <section className="card card-body">
            <h3 className="section-title mb-4">Admission Details</h3>
            <div className="form-grid xl:grid-cols-4">
            <FormField
              label="Class"
              name="class"
              as="select"
              required
              value={formData.class}
              onChange={handleInputChange}
              disabled={isViewMode}
            >
              <option value="">-- Select --</option>
              {classList.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </FormField>

            <FormField
              label="Section"
              name="section"
              as="select"
              required
              value={formData.section}
              onChange={handleInputChange}
              disabled={isViewMode}
            >
              <option value="">-- Select --</option>
              {sectionList.map((section) => (
                <option key={section} value={section}>
                  {section}
                </option>
              ))}
            </FormField>

            <FormField
              label="Admission No"
              name="admissionNo"
              value={formData.admissionNo}
              onChange={handleInputChange}
              disabled={true}
            />
            <FormField
              label="Enrollment No"
              name="enrollment_no"
              value={formData.enrollment_no}
              onChange={handleInputChange}
            />
            <FormField
              label="Admission Date"
              name="admission_date"
              type="date"
              required
              value={formData.admission_date}
              onChange={handleInputChange}
            />
            {/*This RollNumber screen no need to shown in at the time of Creating Student*/}
            {/*<FormField          
              label="Roll Number"
              name="Roll_Number"
              type="number"
              value={formData.Roll_Number}
              onChange={handleInputChange}
              disabled={isViewMode}
            />*/}
            <FormField
              label="Admission Category"
              name="AdmissionCategory"
              as="select"
              required
              value={formData.AdmissionCategory}
              onChange={handleInputChange}
              disabled={isViewMode}
            >
              <option value="">-- Select --</option>
              {admissionCategories.map((c) => <option key={c} value={c}>{c}</option>)}
              {formData.AdmissionCategory && !admissionCategories.includes(formData.AdmissionCategory) && (
                <option value={formData.AdmissionCategory}>{formData.AdmissionCategory}</option>
              )}
            </FormField>
            <FormField
              label="Admission Class"
              name="AdmissionClass"
              value={formData.AdmissionClass}
              required
              onChange={handleInputChange}
              disabled={isViewMode || mode === "edit" && formData.AdmissionClass}
            />
            <FormField
              label="Location"
              name="location"
              as="select"
              value={formData.location}
              onChange={handleInputChange}
              disabled={isViewMode || !canSelectLocation}
            >
              <option value="">-- Select --</option>
              {locationOptions.map((loc) => (
                <option key={loc.code} value={loc.name}>
                  {loc.name}
                </option>
              ))}
            </FormField>
            <FormField
              label="Branch"
              name="branch"
              as="select"
              required
              value={formData.branch}
              onChange={handleInputChange}
              disabled={isViewMode || !canSelectBranch}
            >
              <option value="">-- Select --</option>
              {branchOptions.map((b) => (
                <option key={b.branch_name} value={b.branch_name}>
                  {b.branch_name}
                </option>
              ))}
            </FormField>
            {/*<FormField
              label="Student Status"
              name="StudentStatus"
              as="select"
              value={formData.StudentStatus}
              onChange={handleInputChange}
              disabled={isViewMode}
            >
              <option value="">-- Select --</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </FormField>*/}
            <FormField
              label="Academic Year"
              name="academic_year"
              as="select"
              value={formData.academic_year}
              onChange={handleInputChange}
              disabled={true}
            >
              {academicYearOptions.length > 0 ? (
                academicYearOptions.map(y => (
                  <option key={y.code} value={y.name}>{y.name}</option>
                ))
              ) : (
                <option value={formData.academic_year}>{formData.academic_year}</option>
              )}
            </FormField>
            </div>
          </section>

          {/* --- 2. PERSONAL DETAILS --- */}
          <CollapsibleSection
            title="Personal Details"
            defaultOpen={true}
          >
            <FormField
              label="First Name"
              name="first_name"
              required
              value={formData.first_name}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Last Name"
              name="last_name"
              required
              value={formData.last_name}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Gender"
              name="gender"
              as="select"
              required
              value={formData.gender}
              onChange={handleInputChange}
              disabled={isViewMode}
            >
              <option value="">-- Select --</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
            </FormField>

            <FormField
              label="Date of Birth"
              name="dob"
              type="date"
              required
              value={formData.dob}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Blood Group"
              name="BloodGroup"
              value={formData.BloodGroup}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Aadhar Card No"
              name="Adharcardno"
              required
              value={formData.Adharcardno}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Religion"
              name="Religion"
              value={formData.Religion}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Mother Tongue"
              name="MotherTongue"
              value={formData.MotherTongue}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Caste"
              name="Caste"
              value={formData.Caste}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Category"
              name="Category"
              value={formData.Category}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Student Type"
              name="StudentType"
              value={formData.StudentType}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="House"
              name="House"
              value={formData.House}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Height (cm)"
              name="StudentHeight"
              type="number"
              value={formData.StudentHeight}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Weight (kg)"
              name="StudentWeight"
              type="number"
              value={formData.StudentWeight}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Samagra ID"
              name="SamagraId"
              value={formData.SamagraId}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Child ID"
              name="ChildId"
              value={formData.ChildId}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="PEN"
              name="PEN"
              value={formData.PEN}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
          </CollapsibleSection>

          {/* --- 3. CONTACT DETAILS --- */}
          <CollapsibleSection title="Contact Details">
            <FormField
              label="Phone"
              name="phone"
              required
              value={formData.phone}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Email"
              name="email"
              type="email"
              value={formData.email}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <div className="sm:col-span-2">
              <FormField
                label="Present Address"
                name="presentAddress"
                as="textarea"
                value={formData.presentAddress}
                onChange={handleInputChange}
                disabled={isViewMode}
              />
            </div>
            <FormField
              label="Present City"
              name="presentCity"
              value={formData.presentCity}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Present Pin"
              name="presentPin"
              value={formData.presentPin}
              onChange={handleInputChange}
              disabled={isViewMode}
            />


            <div className="col-span-full">
              <FormField
                label="Same as Present Address"
                name="isSameAddress"
                type="checkbox"
                checked={formData.isSameAddress}
                onChange={handleInputChange}
                disabled={isViewMode}
              />
            </div>

            <div className="sm:col-span-2">
              <FormField
                label="Permanent Address"
                name="permanentAddress"
                as="textarea"
                value={formData.permanentAddress}
                onChange={handleInputChange}
                disabled={isViewMode || formData.isSameAddress}
              />
            </div>
            <FormField
              label="Permanent City"
              name="permanentCity_ui"
              value={formData.permanentCity_ui}
              onChange={handleInputChange}
              disabled={isViewMode || formData.isSameAddress}
            />
          </CollapsibleSection>

          {/* --- 4. PARENT DETAILS --- */}
          <CollapsibleSection title="Parent Details">
            <h4 className="col-span-full eyebrow border-b border-neutral-200 pb-1.5">
              Father's Details
            </h4>
            <FormField
              label="Father Name"
              name="Fatherfirstname"
              required
              value={formData.Fatherfirstname}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="FatherPhone"
              name="FatherPhone"
              required
              value={formData.FatherPhone}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="SMS No"
              name="SmsNo"
              value={formData.SmsNo}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Email"
              name="FatherEmail"
              type="email"
              value={formData.FatherEmail}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Qualification"
              name="PrimaryQualification"
              value={formData.PrimaryQualification}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Occupation"
              name="FatherOccuption"
              value={formData.FatherOccuption}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Company"
              name="FatherCompany"
              value={formData.FatherCompany}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Designation"
              name="FatherDesignation"
              value={formData.FatherDesignation}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Aadhar No"
              name="FatherAadhar"
              value={formData.FatherAadhar}
              onChange={handleInputChange}
              disabled={isViewMode}
            />

            <h4 className="col-span-full eyebrow mt-2 border-b border-neutral-200 pb-1.5">
              Mother's Details
            </h4>
            <FormField
              label="Mother Name"
              name="Motherfirstname"
              required
              value={formData.Motherfirstname}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Phone"
              name="SecondaryPhone"
              value={formData.SecondaryPhone}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Email"
              name="SecondaryEmail"
              type="email"
              value={formData.SecondaryEmail}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Qualification"
              name="SecondaryQualification"
              value={formData.SecondaryQualification}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Occupation"
              name="SecondaryOccupation"
              value={formData.SecondaryOccupation}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Company"
              name="SecondaryCompany"
              value={formData.SecondaryCompany}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Designation"
              name="SecondaryDesignation"
              value={formData.SecondaryDesignation}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Aadhar No"
              name="MotherAadhar"
              value={formData.MotherAadhar}
              onChange={handleInputChange}
              disabled={isViewMode}
            />

            <h4 className="col-span-full eyebrow mt-2 border-b border-neutral-200 pb-1.5">
              Guardian's Details
            </h4>
            <FormField
              label="Name"
              name="GuardianName"
              value={formData.GuardianName}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Relation"
              name="GuardianRelation"
              value={formData.GuardianRelation}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Phone"
              name="GuardianContactNo"
              value={formData.GuardianContactNo}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Qualification"
              name="GuardianQualification"
              value={formData.GuardianQualification}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Occupation"
              name="GuardianOccupation"
              value={formData.GuardianOccupation}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Office Address"
              name="GuardianOfficeAddress"
              value={formData.GuardianOfficeAddress}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
          </CollapsibleSection>

          {/* --- 5. Previous School Details --- */}
          <CollapsibleSection title="Previous School Details">
            <FormField
              label="School Name"
              name="SchoolName"
              value={formData.SchoolName}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="School Class"
              name="PreviousSchoolClass"
              value={formData.PreviousSchoolClass}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="TC Number"
              name="TCNumber"
              value={formData.TCNumber}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
            <FormField
              label="Previous Admission Number"
              name="PreviousAdmissionNumber"
              value={formData.PreviousAdmissionNumber}
              onChange={handleInputChange}
              disabled={isViewMode}
            />
          </CollapsibleSection>

          {/* --- 6. PHOTOS & DOCUMENTS --- */}
          <CollapsibleSection title="Upload Photo">
            <div className="col-span-full flex flex-wrap gap-4">
              <PhotoUpload
                title="Student Photo"
                photo={studentPhoto}
                onPhotoChange={(e) => handlePhotoChange(e, setStudentPhoto)}
                id="student-photo"
                isViewMode={isViewMode}
              />
              {/* <PhotoUpload
                title="Father Photo"
                photo={fatherPhoto}
                onPhotoChange={(e) => handlePhotoChange(e, setFatherPhoto)}
                id="father-photo"
                isViewMode={isViewMode}
              />
              <PhotoUpload
                title="Mother Photo"
                photo={motherPhoto}
                onPhotoChange={(e) => handlePhotoChange(e, setMotherPhoto)}
                id="mother-photo"
                isViewMode={isViewMode}
              />
              <PhotoUpload
                title="Guardian Photo"
                photo={guardianPhoto}
                onPhotoChange={(e) => handlePhotoChange(e, setGuardianPhoto)}
                id="guardian-photo"
                isViewMode={isViewMode}
              /> */}
            </div>

            <div className="col-span-full border-t border-neutral-200 pt-4">
              <h4 className="mb-3 text-sm font-semibold text-neutral-900">
                Admission Documents
              </h4>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label className={LABEL_STYLE} htmlFor="document-type">
                    Document Type
                  </label>
                  <select
                    id="document-type"
                    className="select"
                    value={selectedDocTypeId}
                    onChange={(e) => setSelectedDocTypeId(e.target.value)}
                    disabled={isViewMode}
                  >
                    <option value="">Select document type</option>
                    {documentTypes.map((doc) => (
                      <option key={doc.id} value={String(doc.id)}>
                        {doc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={LABEL_STYLE} htmlFor="document-no">
                    Document Number
                  </label>
                  <input
                    id="document-no"
                    type="text"
                    className={INPUT_STYLE}
                    value={selectedDocNo}
                    onChange={(e) => setSelectedDocNo(e.target.value)}
                    disabled={isViewMode}
                    placeholder="Optional"
                  />
                </div>

                <div>
                  <label className={LABEL_STYLE} htmlFor="document-file">
                    File
                  </label>
                  <input
                    id="document-file"
                    type="file"
                    className="block w-full min-w-0 text-sm text-neutral-600 file:mr-3 file:h-10 file:cursor-pointer file:rounded-md file:border-0 file:bg-primary-50 file:px-4 file:text-sm file:font-medium file:text-primary-700 hover:file:bg-primary-100"
                    onChange={handleDocumentFileChange}
                    disabled={isViewMode}
                  />
                </div>
              </div>

              {!isViewMode && (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <button
                    type="button"
                    onClick={handleAddPendingDocument}
                    className="btn btn-secondary w-full sm:w-auto"
                  >
                    Add Document
                  </button>
                  {documentUploadSuccess && (
                    <span role="status" className="text-sm font-medium text-accent-700">{documentUploadSuccess}</span>
                  )}
                  {documentUploadError && (
                    <span role="alert" className="text-sm font-medium text-danger-600">{documentUploadError}</span>
                  )}
                </div>
              )}

              {pendingDocuments.length > 0 && (
                <div className="mt-4 rounded-lg border border-neutral-200 bg-neutral-50 p-3">
                  <h5 className="mb-2 text-sm font-semibold text-neutral-900">Documents queued for upload</h5>
                  <ul className="space-y-2 text-sm text-neutral-700">
                    {pendingDocuments.map((doc, index) => (
                      <li key={`${doc.document_type_id}-${index}`} className="flex items-center justify-between gap-3 rounded-md border border-neutral-200 bg-white p-3">
                        <div className="min-w-0">
                          <div className="font-semibold">{doc.document_type_name}</div>
                          {doc.document_no && <div className="text-xs text-neutral-500">No: {doc.document_no}</div>}
                          <div className="break-all text-xs text-neutral-500">{doc.file.name}</div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm shrink-0"
                          onClick={() => removePendingDocument(index)}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </CollapsibleSection>



          {/* Promotion History Section */}
          {(mode === 'view' || mode === 'edit') && academicHistory.length > 0 && (
            <CollapsibleSection title="Promotion History" defaultOpen={true}>
              <div className="col-span-full table-wrap">
                <table className="data-table table-stack">
                  <thead>
                    <tr>
                      <th>Academic Year</th>
                      <th>Class</th>
                      <th>Section</th>
                      <th>Roll No</th>
                      <th>Status</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {academicHistory.map((rec) => (
                      <tr key={rec.id}>
                        <td data-label="Academic Year" data-primary>{rec.academic_year}</td>
                        <td data-label="Class">{rec.class}</td>
                        <td data-label="Section">{rec.section}</td>
                        <td data-label="Roll No">{rec.roll_no || '-'}</td>
                        <td data-label="Status">
                          {rec.is_promoted ?
                            <span className="badge badge-success">Promoted</span> :
                            <span className="badge badge-neutral">Enrolled</span>
                          }
                        </td>
                        <td data-label="Date" className="text-neutral-500">
                          {rec.promoted_date ? new Date(rec.promoted_date).toLocaleDateString() :
                            rec.created_at ? new Date(rec.created_at).toLocaleDateString() : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CollapsibleSection>
          )}

          {/* FOOTER BUTTONS: kept in reach while scrolling the long form */}
          <div className="card sticky bottom-2 z-10 flex items-center justify-end gap-2 px-3 py-3 shadow-md sm:px-4">
            <button
              type="button"
              onClick={onCancel}
              className="btn btn-secondary px-3 sm:px-4"
            >
              {mode === "view" ? "Back" : "Cancel"}
            </button>
            {mode !== "view" && (
              <>
                <button
                  type="button"
                  onClick={handleResetClick}
                  className="btn btn-secondary px-3 sm:px-4"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveClick(true)}
                  className="btn btn-primary flex-1 px-3 sm:flex-none sm:px-5"
                >
                  Save & Exit
                </button>
              </>
            )}
          </div>
        </div>
      </form >
    </div >
  );
};

export default CreateStudent;
