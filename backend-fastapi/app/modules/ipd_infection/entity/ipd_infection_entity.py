"""Infection control entity: tables and the precaution, infection-type and antibiotic catalogues."""

ISOLATION_TABLE = "ipd_isolation_precautions"
CASES_TABLE = "ipd_infection_cases"

PRECAUTIONS = {
    "Contact": "Gloves and gown for any contact. For MRSA, C. difficile and other resistant"
               " organisms.",
    "Droplet": "Surgical mask within one metre. For influenza, pertussis, meningococcus.",
    "Airborne": "N95 respirator and a single room with the door shut. For tuberculosis, measles,"
                " chickenpox.",
    "Protective": "Reverse isolation for an immunocompromised patient: protect the patient from"
                  " others.",
}
INFECTION_TYPES = {
    "CAUTI": "Catheter-associated urinary tract infection",
    "CLABSI": "Central line-associated bloodstream infection",
    "VAP": "Ventilator-associated pneumonia",
    "SSI": "Surgical site infection",
    "CDI": "Clostridioides difficile infection",
    "MRSA": "MRSA infection",
    "Other": "Other infection",
}
ACCESS_TARGET_PERCENT = 60
GROUPS = ("Access", "Watch", "Reserve", "Unclassified")

_AWARE_NAMES = {
    "Access": (
        "amoxicillin,ampicillin,benzylpenicillin,benzathine benzylpenicillin,"
        "phenoxymethylpenicillin,cloxacillin,flucloxacillin,dicloxacillin,cefalexin,cefazolin,"
        "cefadroxil,clindamycin,doxycycline,tetracycline,gentamicin,amikacin,metronidazole,"
        "tinidazole,nitrofurantoin,sulfamethoxazole,trimethoprim,cotrimoxazole,chloramphenicol,"
        "pivmecillinam,spectinomycin"),
    "Watch": (
        "azithromycin,clarithromycin,erythromycin,roxithromycin,ciprofloxacin,levofloxacin,"
        "moxifloxacin,ofloxacin,norfloxacin,cefuroxime,cefaclor,cefixime,cefpodoxime,cefdinir,"
        "ceftriaxone,cefotaxime,ceftazidime,cefoperazone,cefepime,piperacillin,meropenem,"
        "imipenem,ertapenem,doripenem,vancomycin,teicoplanin,tobramycin,netilmicin,minocycline,"
        "fosfomycin"),
    "Reserve": (
        "colistin,polymyxin,linezolid,tedizolid,tigecycline,eravacycline,omadacycline,daptomycin,"
        "dalbavancin,oritavancin,telavancin,aztreonam,cefiderocol,ceftolozane,avibactam,"
        "relebactam,vaborbactam,plazomicin"),
}
AWARE = {name: group for group, names in _AWARE_NAMES.items() for name in names.split(",")}
ALIASES = {
    "amoxycillin": "amoxicillin", "cephalexin": "cefalexin", "cephazolin": "cefazolin",
    "cefazoline": "cefazolin", "co trimoxazole": "cotrimoxazole",
    "sulphamethoxazole": "sulfamethoxazole", "penicillin g": "benzylpenicillin",
    "penicillin v": "phenoxymethylpenicillin", "polymyxin b": "polymyxin",
}
COMPANIONS = {"clavulanic": "clavulanic acid", "clavulanate": "clavulanic acid",
              "tazobactam": "tazobactam", "sulbactam": "sulbactam"}
RANK = {"Unclassified": 0, "Access": 1, "Watch": 2, "Reserve": 3}
